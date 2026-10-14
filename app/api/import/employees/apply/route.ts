import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db/prisma";
import { requireApiUser, handle } from "@/lib/api";
import { assertCan } from "@/lib/auth/scope";
import { getActiveOrg } from "@/lib/org";
import { sanitise, type CanonRow, type CleanRow } from "@/lib/sanitise/engine";
import { logActivity } from "@/lib/activity";
import { isWritable, computeDelta, isMassDeactivation, MASS_DEACTIVATION_SHARE } from "@/lib/hris/delta";

const schema = z.object({
  rows: z.array(z.record(z.string(), z.any())),
  method: z.enum(["Excel", "HRIS sync", "Manual"]).default("Excel"),
  // Full-population sources only (HRIS): deactivate active employees the source no longer lists.
  deactivateMissing: z.boolean().default(false),
  // Required when deactivation would hit > MASS_DEACTIVATION_SHARE of active staff or IDs look mismatched.
  confirmMassDeactivation: z.boolean().default(false),
  mapping: z.record(z.string(), z.string()).optional(), // HRIS field map to remember for the next sync
});

export async function POST(req: Request) {
  return handle(async () => {
    const user = await requireApiUser();
    assertCan(user, "data.import", "F");
    const org = await getActiveOrg();
    if (!org) return NextResponse.json({ error: "Complete organisation setup first." }, { status: 400 });

    const parsed = schema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: "Invalid rows" }, { status: 400 });

    const bands = await prisma.jobLevelBand.findMany({ where: { organisationId: org.id }, select: { code: true } });
    const { method, deactivateMissing } = parsed.data;
    const existing = await prisma.employee.findMany({
      where: { organisationId: org.id },
      select: { employeeCode: true, fullName: true, workEmail: true, department: true, jobRole: true, jobLevel: true, businessUnit: true, location: true, active: true },
    });
    const result = sanitise(parsed.data.rows as CanonRow[], {
      validLevels: bands.map((b) => b.code),
      existingCodes: existing.map((e) => e.employeeCode),
    });

    // Write clean, non-duplicate rows that carry the minimum required identity.
    const toWrite = result.cleaned.filter((r: CleanRow) => isWritable(r));

    // Report real changes (not every upsert) so re-syncs read "2 updated", not "299 updated".
    const delta = computeDelta(result.cleaned, existing);
    const { created, updated } = delta;

    // Leavers: only when the source is the whole active population and actually returned rows.
    // Anyone the source lists stays active, even if their row was skipped for a missing field.
    const keep = new Set(result.cleaned.map((r) => r.employeeCode).filter((c): c is string => !!c));
    const willDeactivate = deactivateMissing && method === "HRIS sync" && toWrite.length > 0;
    if (willDeactivate && !parsed.data.confirmMassDeactivation) {
      const leaving = existing.filter((e) => e.active && !keep.has(e.employeeCode)).length;
      if (isMassDeactivation(leaving, delta.activeExisting) || (leaving > 0 && delta.idMismatch)) {
        return NextResponse.json({
          error: delta.idMismatch
            ? `This would deactivate ${leaving} employees, but many "new" records match existing people by email or ID format — the HRIS may write Employee IDs differently. Nothing was applied.`
            : `This would deactivate ${leaving} of ${delta.activeExisting} active employees (over ${Math.round(MASS_DEACTIVATION_SHARE * 100)}%). Nothing was applied — confirm the mass deactivation in the dry-run if this is intended.`,
          code: "MASS_DEACTIVATION", leaving,
        }, { status: 409 });
      }
    }

    // Fields the source doesn't carry at all (unmapped) must not wipe what is already on file.
    const provided = new Set(parsed.data.rows.flatMap((r) => Object.keys(r)));
    const keepIfAbsent = <T,>(field: string, v: T) => (provided.has(field) ? v : undefined);
    for (const r of toWrite) {
      await prisma.employee.upsert({
        where: { organisationId_employeeCode: { organisationId: org.id, employeeCode: r.employeeCode! } },
        update: {
          fullName: r.fullName!, workEmail: r.workEmail!, department: r.department!,
          businessUnit: keepIfAbsent("businessUnit", r.businessUnit ?? null), jobRole: r.jobRole!, jobLevel: r.jobLevel!,
          consent: keepIfAbsent("consent", r.consent === true), location: keepIfAbsent("location", r.location ?? null),
          team: keepIfAbsent("team", r.team ?? null), employmentType: keepIfAbsent("employmentType", r.employmentType ?? null), active: true,
        },
        create: {
          organisationId: org.id, employeeCode: r.employeeCode!, fullName: r.fullName!,
          workEmail: r.workEmail!, department: r.department!, businessUnit: r.businessUnit ?? null,
          jobRole: r.jobRole!, jobLevel: r.jobLevel!, consent: r.consent === true,
          location: r.location ?? null, team: r.team ?? null, employmentType: r.employmentType ?? null,
          // Manager linked in a second pass below (needs all records to exist first).
        },
      });
    }

    let deactivated = 0;
    if (willDeactivate) {
      deactivated = (await prisma.employee.updateMany({ where: { organisationId: org.id, active: true, employeeCode: { notIn: [...keep] } }, data: { active: false } })).count;
    }

    // Second pass: link reporting managers by code or email.
    const all = await prisma.employee.findMany({ where: { organisationId: org.id }, select: { id: true, employeeCode: true, workEmail: true } });
    const byCode = new Map(all.map((e) => [e.employeeCode, e.id]));
    const byEmail = new Map(all.map((e) => [e.workEmail.toLowerCase(), e.id]));
    for (const r of toWrite) {
      const mgr = typeof r.manager === "string" ? r.manager : "";
      if (!mgr) continue;
      const mgrId = byCode.get(mgr) || byEmail.get(mgr.toLowerCase());
      const selfId = byCode.get(r.employeeCode!);
      if (mgrId && selfId && mgrId !== selfId) {
        await prisma.employee.update({ where: { id: selfId }, data: { managerId: mgrId } });
      }
    }

    await prisma.importBatch.upsert({
      where: { organisationId_source: { organisationId: org.id, source: "employeeMaster" } },
      update: { status: "applied", method, statsJson: JSON.stringify({ ...result.stats, meter: result.meter, created, updated, deactivated }) },
      create: { organisationId: org.id, source: "employeeMaster", status: "applied", method, statsJson: JSON.stringify({ ...result.stats, meter: result.meter, created, updated, deactivated }) },
    });

    if (method === "HRIS sync") {
      await prisma.hrisConnection.updateMany({
        where: { organisationId: org.id },
        data: {
          lastSyncAt: new Date(),
          lastSyncStatsJson: JSON.stringify({ pulled: result.stats.parsed, created, updated, deactivated, skipped: result.cleaned.length - toWrite.length }),
          ...(parsed.data.mapping ? { fieldMapJson: JSON.stringify(parsed.data.mapping) } : {}),
        },
      });
    }

    await prisma.organisation.update({ where: { id: org.id }, data: { headcount: await prisma.employee.count({ where: { organisationId: org.id, active: true } }) } });

    await logActivity({
      actor: user, category: "Data Import",
      action: `${method === "HRIS sync" ? "HRIS sync" : "Imported"}: ${created} new, ${updated} updated${deactivated ? `, ${deactivated} deactivated` : ""} employees (readiness ${result.meter.score}% · ${result.meter.band})`,
      entityType: "ImportBatch", entityId: org.id,
    });

    return NextResponse.json({ ok: true, created, updated, deactivated, meter: result.meter, stats: result.stats });
  });
}

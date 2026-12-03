import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db/prisma";
import { requireApiUser, handle } from "@/lib/api";
import { assertCan } from "@/lib/auth/scope";
import { getActiveOrg } from "@/lib/org";
import { sanitise, type CanonRow, type CleanRow } from "@/lib/sanitise/engine";
import { loadImportContext, fillFromExisting } from "@/lib/sanitise/context";
import { logActivity } from "@/lib/activity";
import { inviteEmployeesWithoutLogin } from "@/lib/auth/invites";
import { isWritable, computeDelta, isMassDeactivation, MASS_DEACTIVATION_SHARE } from "@/lib/hris/delta";
import { getT } from "@/lib/i18n/server";

// AI calls / bulk work can run for minutes; serverless hosts (Vercel) cut functions off at this limit.
export const maxDuration = 300;

// Apply (BRD v2.1 §6.1): writes the staged rows as the cycle's employee master.
// - Every row with an Employee ID + full name is written; missing / invalid values stay blank,
//   the open flags go to issuesJson and a missing Required value sets excludedFromAssessment
//   (decision 9 — no defaults, nothing silently dropped).
// - Excel re-import REPLACES the master: IDs no longer present are deactivated, after the user
//   confirmed the adds / updates / removals. HRIS deactivates leavers when asked (with the v2
//   mass-deactivation and ID-mismatch guards). Manual entry only adds / corrects records.
// - Managers and secondary (dotted-line) managers are linked in a second pass.
// - organisation.headcount becomes the applied active count; declaredHeadcount is left alone.
const schema = z.object({
  rows: z.array(z.record(z.string(), z.any())),
  method: z.enum(["Excel", "HRIS sync", "Manual"]).default("Excel"),
  /** File name, HRIS provider name, or "Manual" — named in the audit entry. */
  sourceName: z.string().max(300).optional(),
  decisions: z.record(z.string(), z.enum(["accept", "skip"])).optional(),
  // Full-population sources only (HRIS): deactivate active employees the source no longer lists.
  deactivateMissing: z.boolean().default(false),
  // Required when deactivation would hit > MASS_DEACTIVATION_SHARE of active staff or IDs look mismatched,
  // and for every Excel re-import that removes employees (the replace confirmation).
  confirmMassDeactivation: z.boolean().default(false),
  mapping: z.record(z.string(), z.string()).optional(), // HRIS field map to remember for the next sync
});

const s = (v: unknown) => (typeof v === "string" ? v : v == null ? "" : String(v));

export async function POST(req: Request) {
  const t = await getT();
  return handle(async () => {
    const user = await requireApiUser();
    assertCan(user, "data.import", "F");
    const org = await getActiveOrg();
    if (!org) return NextResponse.json({ error: t("Complete organisation setup first.") }, { status: 400 });

    const parsed = schema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: t("Invalid rows") }, { status: 400 });
    const { method, deactivateMissing } = parsed.data;
    if (!parsed.data.rows.length) return NextResponse.json({ error: t("Nothing is staged to apply.") }, { status: 400 });

    const ctx = await loadImportContext(org);
    const existing = await prisma.employee.findMany({
      where: { organisationId: org.id },
      select: { employeeCode: true, fullName: true, workEmail: true, department: true, jobRole: true, jobLevel: true, businessUnit: true, location: true, active: true },
    });
    // Manual entry corrects records: blanks are filled from what is already on file.
    const staged = method === "Manual" ? await fillFromExisting(org.id, parsed.data.rows as CanonRow[]) : (parsed.data.rows as CanonRow[]);
    const result = sanitise(staged, {
      validLevels: ctx.bands.map((b) => b.code),
      existingCodes: existing.map((e) => e.employeeCode),
      existingEmails: existing.map((e) => e.workEmail || "").filter(Boolean),
      required: ctx.required,
      fields: ctx.fields,
      departments: ctx.lists.departments,
      decisions: parsed.data.decisions,
    });

    const toWrite = result.cleaned.filter((r: CleanRow) => isWritable(r));
    if (!toWrite.length) return NextResponse.json({ error: t("No row has both an Employee ID and a full name — nothing can be applied.") }, { status: 400 });

    // Fields the source doesn't carry at all (unmapped) must not wipe what is already on file.
    const provided = new Set(staged.flatMap((r) => Object.keys(r)));
    const delta = computeDelta(result.cleaned, existing, provided);
    const { created, updated } = delta;

    // Removals: an Excel re-import replaces the master; HRIS only when asked; Manual never.
    const keep = new Set(result.cleaned.map((r) => r.employeeCode).filter((c): c is string => !!c));
    // The Super Admin's / Admins' own records (created from their profile) are never removed by a re-import.
    const owners = await prisma.user.findMany({ where: { role: { in: ["SUPER_ADMIN", "ADMIN"] }, employeeId: { not: null } }, select: { employee: { select: { employeeCode: true } } } });
    owners.forEach((o) => { if (o.employee) keep.add(o.employee.employeeCode); });
    const leaving = existing.filter((e) => e.active && !keep.has(e.employeeCode)).length;
    const willDeactivate = leaving > 0 && (method === "Excel" || (method === "HRIS sync" && deactivateMissing));
    if (willDeactivate && !parsed.data.confirmMassDeactivation) {
      const risky = isMassDeactivation(leaving, delta.activeExisting) || !!delta.idMismatch;
      if (method === "Excel" || risky) {
        return NextResponse.json({
          error: delta.idMismatch
            ? t("This would deactivate {leaving} employees, but many \"new\" records match existing people by email or ID format — the source may write Employee IDs differently. Nothing was applied.", { leaving })
            : method === "Excel"
              ? (leaving === 1 ? t("This re-import replaces the employee master and would deactivate 1 employee not in the file. Nothing was applied — confirm the replacement first.") : t("This re-import replaces the employee master and would deactivate {leaving} employees not in the file. Nothing was applied — confirm the replacement first.", { leaving }))
              : t("This would deactivate {leaving} of {activeExisting} active employees (over {percent}%). Nothing was applied — confirm the mass deactivation in the dry-run if this is intended.", { leaving, activeExisting: delta.activeExisting, percent: Math.round(MASS_DEACTIVATION_SHARE * 100) }),
          code: "MASS_DEACTIVATION", leaving,
        }, { status: 409 });
      }
    }

    const has = (k: string) => provided.has(k);
    const extKeys = [...provided].filter((k) => k.startsWith("x:"));
    const current = new Map((await prisma.employee.findMany({ where: { organisationId: org.id }, select: { employeeCode: true, extendedJson: true } })).map((e) => [e.employeeCode, e.extendedJson]));

    for (const r of toWrite) {
      const code = r.employeeCode!;
      // Extended / custom attribute values are merged into extendedJson (unmapped keys kept).
      let ext: Record<string, unknown> = {};
      try { ext = JSON.parse(current.get(code) || "{}"); } catch { ext = {}; }
      for (const k of extKeys) { const v = s(r[k]); if (v) ext[k.slice(2)] = v; else delete ext[k.slice(2)]; }
      const extendedJson = Object.keys(ext).length ? JSON.stringify(ext) : null;
      const flags = {
        issuesJson: r._problems.length ? JSON.stringify(r._problems) : null,
        excludedFromAssessment: r._excluded,
      };
      const days = s(r.availableTrainingDays) ? Number(r.availableTrainingDays) : null;
      const opt = <T,>(k: string, v: T) => (has(k) ? v : undefined);
      await prisma.employee.upsert({
        where: { organisationId_employeeCode: { organisationId: org.id, employeeCode: code } },
        update: {
          fullName: r.fullName!,
          workEmail: opt("workEmail", r.workEmail || null), department: opt("department", r.department || null),
          businessUnit: opt("businessUnit", r.businessUnit || null), jobRole: opt("jobRole", r.jobRole || null),
          jobLevel: opt("jobLevel", r.jobLevel || null), consent: opt("consent", r.consent === true),
          location: opt("location", r.location || null), team: opt("team", r.team || null),
          employmentType: opt("employmentType", r.employmentType || null), availableTrainingDays: opt("availableTrainingDays", days),
          ...(extKeys.length ? { extendedJson } : {}), ...flags, active: true,
        },
        create: {
          organisationId: org.id, employeeCode: code, fullName: r.fullName!,
          workEmail: r.workEmail || null, department: r.department || null, businessUnit: r.businessUnit || null,
          jobRole: r.jobRole || null, jobLevel: r.jobLevel || null, consent: r.consent === true,
          location: r.location || null, team: r.team || null, employmentType: r.employmentType || null,
          availableTrainingDays: days, extendedJson, ...flags,
          // Managers linked in a second pass below (needs all records to exist first).
        },
      });
    }

    let deactivated = 0;
    if (willDeactivate) {
      deactivated = (await prisma.employee.updateMany({ where: { organisationId: org.id, active: true, employeeCode: { notIn: [...keep] } }, data: { active: false } })).count;
    }

    // Second pass: link reporting managers and (matrix) dotted-line managers by code or email.
    const all = await prisma.employee.findMany({ where: { organisationId: org.id }, select: { id: true, employeeCode: true, workEmail: true } });
    const byCode = new Map(all.map((e) => [e.employeeCode, e.id]));
    const byEmail = new Map(all.filter((e) => e.workEmail).map((e) => [e.workEmail!.toLowerCase(), e.id]));
    const resolve = (v: unknown) => { const m = s(v); return m ? byCode.get(m) || byEmail.get(m.toLowerCase()) || null : null; };
    for (const r of toWrite) {
      const selfId = byCode.get(r.employeeCode!);
      if (!selfId) continue;
      const data: { managerId?: string | null; secondaryManagerId?: string | null } = {};
      if (has("manager")) { const id = resolve(r.manager); data.managerId = id && id !== selfId ? id : null; }
      if (has("secondaryManager")) { const id = resolve(r.secondaryManager); data.secondaryManagerId = id && id !== selfId ? id : null; }
      if (Object.keys(data).length) await prisma.employee.update({ where: { id: selfId }, data });
    }

    // Department / BU / site / team lists come from the applied data.
    const active = await prisma.employee.findMany({ where: { organisationId: org.id, active: true }, select: { department: true, businessUnit: true, location: true, team: true } });
    const distinct = (xs: (string | null)[]) => [...new Set(xs.filter((x): x is string => !!x))].sort();
    const lists = { departments: distinct(active.map((e) => e.department)), businessUnits: distinct(active.map((e) => e.businessUnit)), sites: distinct(active.map((e) => e.location)), teams: distinct(active.map((e) => e.team)) };
    const activeCount = active.length;
    const sourceName = (parsed.data.sourceName || "").trim() || (method === "Manual" ? "Manual" : method === "HRIS sync" ? "HRIS" : "file");
    const stats = {
      ...result.stats, meter: result.meter, created, updated, deactivated, written: toWrite.length,
      excluded: toWrite.filter((r) => r._excluded).length, flagged: toWrite.filter((r) => r._problems.length).length,
      activeCount, lists, source: sourceName, // meterAck intentionally reset: a new apply needs a new acknowledgement
    };
    await prisma.importBatch.upsert({
      where: { organisationId_source: { organisationId: org.id, source: "employeeMaster" } },
      update: { status: "applied", method, fileName: method === "Excel" ? sourceName : null, statsJson: JSON.stringify(stats) },
      create: { organisationId: org.id, source: "employeeMaster", status: "applied", method, fileName: method === "Excel" ? sourceName : null, statsJson: JSON.stringify(stats) },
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

    // The applied active count is the cycle population; the declared "employees in scope" stays as set up.
    await prisma.organisation.update({ where: { id: org.id }, data: { headcount: activeCount } });

    await logActivity({
      actor: user, category: "Data Import",
      action: `Applied Employee Master — ${toWrite.length} rows from ${sourceName}`,
      entityType: "ImportBatch", entityId: org.id,
      after: { method, created, updated, deactivated, flagged: stats.flagged, excludedFromAssessment: stats.excluded, rejected: result.stats.rejected, meter: `${result.meter.score}% · ${result.meter.band}` },
    });

    // Every employee now on the master with a work email and no login is invited by email.
    const invited = await inviteEmployeesWithoutLogin(org.id);
    if (invited) {
      await logActivity({ actor: user, category: "Access", action: `Sent sign-in invitations to ${invited} employee${invited === 1 ? "" : "s"} added by the import`, entityType: "User" });
    }

    return NextResponse.json({ ok: true, created, updated, deactivated, invited, written: toWrite.length, meter: result.meter, stats: result.stats, activeCount, declaredHeadcount: org.declaredHeadcount });
  });
}

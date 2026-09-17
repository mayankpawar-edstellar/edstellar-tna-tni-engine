import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db/prisma";
import { requireApiUser, handle } from "@/lib/api";
import { assertCan } from "@/lib/auth/scope";
import { getActiveOrg } from "@/lib/org";
import { sanitise, type CanonRow, type CleanRow } from "@/lib/sanitise/engine";
import { logActivity } from "@/lib/activity";

const schema = z.object({ rows: z.array(z.record(z.string(), z.any())) });

export async function POST(req: Request) {
  return handle(async () => {
    const user = await requireApiUser();
    assertCan(user, "data.import", "F");
    const org = await getActiveOrg();
    if (!org) return NextResponse.json({ error: "Complete organisation setup first." }, { status: 400 });

    const parsed = schema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: "Invalid rows" }, { status: 400 });

    const bands = await prisma.jobLevelBand.findMany({ where: { organisationId: org.id }, select: { code: true } });
    const existing = await prisma.employee.findMany({ where: { organisationId: org.id }, select: { employeeCode: true } });
    const result = sanitise(parsed.data.rows as CanonRow[], {
      validLevels: bands.map((b) => b.code),
      existingCodes: existing.map((e) => e.employeeCode),
    });

    // Write clean, non-duplicate rows that carry the minimum required identity.
    const toWrite = result.cleaned.filter(
      (r: CleanRow) => !r._duplicate && r.employeeCode && r.fullName && r.workEmail && r.department && r.jobRole && r.jobLevel
    );

    let created = 0;
    for (const r of toWrite) {
      await prisma.employee.upsert({
        where: { organisationId_employeeCode: { organisationId: org.id, employeeCode: r.employeeCode! } },
        update: {
          fullName: r.fullName!, workEmail: r.workEmail!, department: r.department!,
          businessUnit: r.businessUnit ?? null, jobRole: r.jobRole!, jobLevel: r.jobLevel!,
          consent: r.consent === true, location: r.location ?? null, team: r.team ?? null,
          employmentType: r.employmentType ?? null,
        },
        create: {
          organisationId: org.id, employeeCode: r.employeeCode!, fullName: r.fullName!,
          workEmail: r.workEmail!, department: r.department!, businessUnit: r.businessUnit ?? null,
          jobRole: r.jobRole!, jobLevel: r.jobLevel!, consent: r.consent === true,
          location: r.location ?? null, team: r.team ?? null, employmentType: r.employmentType ?? null,
          // Manager linked in a second pass below (needs all records to exist first).
        },
      });
      created++;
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
      update: { status: "applied", method: "Excel", statsJson: JSON.stringify({ ...result.stats, meter: result.meter, created }) },
      create: { organisationId: org.id, source: "employeeMaster", status: "applied", method: "Excel", statsJson: JSON.stringify({ ...result.stats, meter: result.meter, created }) },
    });

    await prisma.organisation.update({ where: { id: org.id }, data: { headcount: await prisma.employee.count({ where: { organisationId: org.id } }) } });

    await logActivity({
      actor: user, category: "Data Import",
      action: `Imported ${created} employees (readiness ${result.meter.score}% · ${result.meter.band})`,
      entityType: "ImportBatch", entityId: org.id,
    });

    return NextResponse.json({ ok: true, created, meter: result.meter, stats: result.stats });
  });
}

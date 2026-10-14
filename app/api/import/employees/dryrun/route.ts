import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db/prisma";
import { requireApiUser, handle } from "@/lib/api";
import { assertCan } from "@/lib/auth/scope";
import { getActiveOrg } from "@/lib/org";
import { sanitise, type CanonRow } from "@/lib/sanitise/engine";
import { computeDelta } from "@/lib/hris/delta";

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
    const existing = await prisma.employee.findMany({
      where: { organisationId: org.id },
      select: { employeeCode: true, fullName: true, workEmail: true, department: true, jobRole: true, jobLevel: true, businessUnit: true, location: true, active: true },
    });

    const result = sanitise(parsed.data.rows as CanonRow[], {
      validLevels: bands.map((b) => b.code),
      existingCodes: existing.map((e) => e.employeeCode),
    });

    // Against an already-populated cycle (re-import / HRIS re-sync) also preview the delta.
    const delta = existing.length ? computeDelta(result.cleaned, existing) : null;
    return NextResponse.json({ result, delta });
  });
}

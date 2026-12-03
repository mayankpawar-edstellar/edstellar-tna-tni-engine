import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db/prisma";
import { requireApiUser, handle } from "@/lib/api";
import { assertCan } from "@/lib/auth/scope";
import { getActiveOrg } from "@/lib/org";
import { sanitise, type CanonRow } from "@/lib/sanitise/engine";
import { loadImportContext, fillFromExisting } from "@/lib/sanitise/context";
import { computeDelta } from "@/lib/hris/delta";
import { getT } from "@/lib/i18n/server";

// AI calls / bulk work can run for minutes; serverless hosts (Vercel) cut functions off at this limit.
export const maxDuration = 300;

// Dry-run (BRD v2.1 §6.1): validates the staged rows against the composed field set from setup —
// every Required field is checked — and previews the change against the current master. Nothing is
// written to employees; the employee-master batch moves to "In progress" on its first dry-run.
const schema = z.object({
  rows: z.array(z.record(z.string(), z.any())),
  method: z.enum(["Excel", "HRIS sync", "Manual"]).default("Excel"),
  decisions: z.record(z.string(), z.enum(["accept", "skip"])).optional(),
});

export async function POST(req: Request) {
  const t = await getT();
  return handle(async () => {
    const user = await requireApiUser();
    assertCan(user, "data.import", "F");
    const org = await getActiveOrg();
    if (!org) return NextResponse.json({ error: t("Complete organisation setup first.") }, { status: 400 });

    const parsed = schema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: t("Invalid rows") }, { status: 400 });
    if (!parsed.data.rows.length) return NextResponse.json({ error: t("Nothing is staged — upload a file, sync the HRIS or add records first.") }, { status: 400 });

    const { method } = parsed.data;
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

    // Against an already-populated cycle (re-import / HRIS re-sync) also preview the delta.
    const provided = new Set(staged.flatMap((r) => Object.keys(r)));
    const delta = existing.length ? computeDelta(result.cleaned, existing, provided) : null;

    await prisma.importBatch.updateMany({
      where: { organisationId: org.id, source: "employeeMaster", status: "not_started" },
      data: { status: "in_progress" },
    });

    // The full cleaned rows stay server-side (Apply re-runs the same rules); the client gets the report.
    const { cleaned, ...report } = result;
    return NextResponse.json({ result: { ...report, cleanedCount: cleaned.length }, delta });
  });
}

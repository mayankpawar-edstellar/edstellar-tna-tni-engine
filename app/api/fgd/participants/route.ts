import { focusGroupsOff, FOCUS_GROUPS_OFF_MSG } from "@/lib/settings";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/db/prisma";
import { requireApiUser, handle } from "@/lib/api";
import { assertCan } from "@/lib/auth/scope";
import { getActiveOrg } from "@/lib/org";
import { logActivity } from "@/lib/activity";
import { readSheet, pick } from "@/lib/fgd/sheet";
import { DEFAULT_PARTICIPANT_ROLE, isEmail } from "@/lib/fgd/rules";
import { getT } from "@/lib/i18n/server";

// Focus-group participant Bulk upload (BRD v2.1 §6.6). The client uploads ONLY the employees selected
// for the focus groups — a selective sample, not the workforce. Columns: name, department, role,
// email (fuzzy header match; job level is read when present). Two steps: the first call validates the
// file and returns "N rows detected"; the second (confirm=true) loads them. Loading APPENDS to the
// roster — existing participants, groups and assignments are never removed. New people start unassigned.
export async function POST(req: Request) {
  const t = await getT();
  return handle(async () => {
    const user = await requireApiUser();
    assertCan(user, "fgd.manage", "E");
    const org = await getActiveOrg();
    if (!org) return NextResponse.json({ error: t("No cycle.") }, { status: 400 });
    if (await focusGroupsOff(org.id)) return NextResponse.json({ error: t(FOCUS_GROUPS_OFF_MSG) }, { status: 409 });

    const form = await req.formData().catch(() => null);
    const file = form?.get("file");
    if (!file || typeof file === "string") return NextResponse.json({ error: t("Choose a .xlsx or .csv file.") }, { status: 400 });
    const confirm = form?.get("confirm") === "true";

    let rows: Record<string, string>[];
    try {
      rows = readSheet(file.name, Buffer.from(await file.arrayBuffer()));
    } catch (e) {
      return NextResponse.json({ error: e instanceof Error ? t(e.message) : t("Could not read that file.") }, { status: 400 });
    }
    const parsed = rows.map((r) => ({
      name: pick(r, ["fullname", "employeename", "name", "employee"]),
      department: pick(r, ["department", "dept", "function", "businessunit"]),
      role: pick(r, ["jobrole", "role", "title", "designation"]),
      email: pick(r, ["workemail", "emailaddress", "email", "mail"]),
      jobLevel: pick(r, ["joblevel", "level", "band", "grade"]),
    }));
    const people = parsed.filter((p) => p.name);
    if (!people.length) return NextResponse.json({ error: t("No participant names found in that file. Expected columns: name, department, role, email.") }, { status: 400 });

    // Validation summary (step 1): rows without a name are skipped; rows without a valid email load
    // but cannot be invited; rows already on the roster (same email, or same name + department) are skipped.
    const existing = await prisma.fGParticipant.findMany({ where: { OR: [{ organisationId: org.id }, { focusGroup: { organisationId: org.id } }] }, select: { name: true, department: true, email: true } });
    const seenEmail = new Set(existing.map((e) => (e.email ?? "").toLowerCase()).filter(Boolean));
    const seenName = new Set(existing.map((e) => `${e.name.toLowerCase()}|${(e.department ?? "").toLowerCase()}`));
    const fresh: typeof people = [];
    let duplicates = 0;
    for (const p of people) {
      const em = p.email.toLowerCase(), nk = `${p.name.toLowerCase()}|${p.department.toLowerCase()}`;
      if ((em && seenEmail.has(em)) || seenName.has(nk)) { duplicates++; continue; }
      if (em) seenEmail.add(em);
      seenName.add(nk);
      fresh.push(p);
    }
    const noName = parsed.length - people.length;
    const noEmail = fresh.filter((p) => !isEmail(p.email)).map((p) => p.name);
    const summary = { rows: parsed.length, valid: fresh.length, noName, duplicates, noEmail, fileName: file.name };

    if (!confirm) return NextResponse.json({ ok: true, preview: true, ...summary });
    if (!fresh.length) return NextResponse.json({ error: t("Every row in that file is already on the roster."), ...summary }, { status: 400 });

    // Link to employee records by email, then by name (roster convenience only, BRD §6.6).
    const emps = await prisma.employee.findMany({ where: { organisationId: org.id }, select: { id: true, fullName: true, workEmail: true, department: true, jobLevel: true, jobRole: true } });
    const byEmail = new Map(emps.filter((e) => e.workEmail).map((e) => [e.workEmail!.toLowerCase(), e]));
    const byName = new Map(emps.map((e) => [e.fullName.trim().toLowerCase(), e]));
    let linked = 0;
    await prisma.$transaction([
      prisma.fGParticipant.createMany({
        data: fresh.map((p) => {
          const e = byEmail.get(p.email.toLowerCase()) ?? byName.get(p.name.toLowerCase());
          if (e) linked++;
          return {
            organisationId: org.id, focusGroupId: null, employeeId: e?.id ?? null, name: p.name,
            department: p.department || e?.department || null, jobLevel: p.jobLevel || e?.jobLevel || null,
            role: p.role || e?.jobRole || DEFAULT_PARTICIPANT_ROLE, email: isEmail(p.email) ? p.email.trim() : e?.workEmail ?? null,
          };
        }),
      }),
      prisma.organisation.update({ where: { id: org.id }, data: { fgdParticipantFile: file.name } }),
    ]);

    await logActivity({ actor: user, category: "Focus Groups", action: `Bulk-uploaded ${fresh.length} focus-group participants from ${file.name}${duplicates ? ` (${duplicates} duplicates skipped)` : ""}`, entityType: "Organisation", entityId: org.id });
    return NextResponse.json({ ok: true, participants: fresh.length, linked, ...summary });
  });
}

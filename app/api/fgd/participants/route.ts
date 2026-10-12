import { NextResponse } from "next/server";
import { prisma } from "@/lib/db/prisma";
import { requireApiUser, handle } from "@/lib/api";
import { assertCan } from "@/lib/auth/scope";
import { getActiveOrg } from "@/lib/org";
import { logActivity } from "@/lib/activity";
import { readSheet, pick } from "@/lib/fgd/sheet";

// Focus-group participant upload (prototype v2.0): the client uploads ONLY the employees selected
// for the focus groups — a selective sample, not the workforce. Columns: Name, Department, Job
// level, Role (fuzzy header match). Replaces the previous roster and groups (participants land
// unassigned, ready to be dealt into groups).
export async function POST(req: Request) {
  return handle(async () => {
    const user = await requireApiUser();
    assertCan(user, "fgd.manage", "E");
    const org = await getActiveOrg();
    if (!org) return NextResponse.json({ error: "No cycle." }, { status: 400 });

    const form = await req.formData().catch(() => null);
    const file = form?.get("file");
    if (!file || typeof file === "string") return NextResponse.json({ error: "Choose a .xlsx or .csv file." }, { status: 400 });
    const confirm = form?.get("confirm") === "true";

    let rows: Record<string, string>[];
    try {
      rows = readSheet(file.name, Buffer.from(await file.arrayBuffer()));
    } catch (e) {
      return NextResponse.json({ error: e instanceof Error ? e.message : "Could not read that file." }, { status: 400 });
    }
    const people = rows
      .map((r) => ({
        name: pick(r, ["fullname", "employeename", "name", "employee"]),
        department: pick(r, ["department", "dept", "function", "businessunit"]),
        jobLevel: pick(r, ["joblevel", "level", "band", "grade"]),
        role: pick(r, ["jobrole", "role", "title", "designation"]),
      }))
      .filter((p) => p.name);
    if (!people.length) return NextResponse.json({ error: "No participant names found in that file. Expected columns: Name, Department, Job level, Role." }, { status: 400 });

    // Replacing the roster recreates the groups — guard captured notes against silent loss.
    const groupIds = (await prisma.focusGroup.findMany({ where: { organisationId: org.id }, select: { id: true } })).map((g) => g.id);
    const obsCount = groupIds.length ? await prisma.observation.count({ where: { focusGroupId: { in: groupIds } } }) : 0;
    if (obsCount > 0 && !confirm) {
      return NextResponse.json({ error: `Replacing the participant list removes the existing groups and their ${obsCount} captured observation${obsCount > 1 ? "s" : ""}.`, needsConfirm: true }, { status: 409 });
    }

    // Link to employee records by name where possible (roster convenience only, BRD §6.6).
    const emps = await prisma.employee.findMany({ where: { organisationId: org.id }, select: { id: true, fullName: true, department: true, jobLevel: true, jobRole: true } });
    const byName = new Map(emps.map((e) => [e.fullName.trim().toLowerCase(), e]));

    await prisma.$transaction([
      prisma.fGParticipant.deleteMany({ where: { OR: [{ organisationId: org.id }, { focusGroupId: { in: groupIds } }] } }),
      prisma.focusGroup.deleteMany({ where: { organisationId: org.id } }),
      prisma.fGParticipant.createMany({
        data: people.map((p) => {
          const e = byName.get(p.name.toLowerCase());
          return {
            organisationId: org.id, focusGroupId: null, employeeId: e?.id ?? null, name: p.name,
            department: p.department || e?.department || null, jobLevel: p.jobLevel || e?.jobLevel || null, role: p.role || e?.jobRole || null,
          };
        }),
      }),
      prisma.organisation.update({ where: { id: org.id }, data: { fgdParticipantFile: file.name, fgdGroupsSavedAt: null } }),
    ]);

    await logActivity({ actor: user, category: "Focus Groups", action: `Uploaded ${people.length} focus-group participants from ${file.name}`, entityType: "Organisation", entityId: org.id });
    return NextResponse.json({ ok: true, participants: people.length, linked: people.filter((p) => byName.has(p.name.toLowerCase())).length });
  });
}

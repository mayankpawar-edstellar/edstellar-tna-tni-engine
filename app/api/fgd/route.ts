import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db/prisma";
import { requireApiUser, handle } from "@/lib/api";
import { assertCan } from "@/lib/auth/scope";
import { getActiveOrg } from "@/lib/org";
import { logActivity } from "@/lib/activity";

// Focus-group management (BRD §6.6): groups, participants, structured observations, and theme
// confirmation/triangulation. fgd.manage is Facilitator-only for mutations (BRD §11.3).
const schema = z.object({ action: z.string() }).passthrough();

async function resolveItem(organisationId: string, name: string): Promise<{ type: string; key: string | null }> {
  if (!name || name.toLowerCase() === "net-new") return { type: "net-new", key: null };
  const skill = await prisma.skill.findFirst({ where: { organisationId, name: { equals: name }, retired: false } });
  if (skill) return { type: "skill", key: skill.id };
  const comp = await prisma.competency.findFirst({ where: { organisationId, name: { equals: name }, retired: false } });
  if (comp) return { type: "competency", key: comp.id };
  return { type: "net-new", key: null };
}

export async function POST(req: Request) {
  return handle(async () => {
    const user = await requireApiUser();
    assertCan(user, "fgd.manage", "E"); // Facilitator
    const org = await getActiveOrg();
    if (!org) return NextResponse.json({ error: "No cycle." }, { status: 400 });

    const parsed = schema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: "Invalid request" }, { status: 400 });
    const p = parsed.data as Record<string, unknown>;
    const S = (k: string) => (typeof p[k] === "string" ? (p[k] as string) : "");

    switch (p.action) {
      case "createGroup": {
        const g = await prisma.focusGroup.create({ data: { organisationId: org.id, name: S("name") || "New group", facilitatorName: S("facilitatorName") || user.name, location: S("location") || null, scheduledAt: S("scheduledAt") ? new Date(S("scheduledAt")) : null } });
        await logActivity({ actor: user, category: "Focus Groups", action: `Created focus group "${g.name}"`, entityType: "FocusGroup", entityId: g.id });
        return NextResponse.json({ ok: true, id: g.id });
      }
      case "autoSetup": {
        // Create N mixed cross-functional groups and import a client-selected ~10% sample.
        const existing = await prisma.focusGroup.count({ where: { organisationId: org.id } });
        if (existing > 0) return NextResponse.json({ error: "Focus groups already exist. Delete them first to re-run setup." }, { status: 409 });
        const employees = await prisma.employee.findMany({ where: { organisationId: org.id, active: true }, select: { id: true, fullName: true, department: true, jobRole: true } });
        const sampleSize = Math.max(8, Math.round(employees.length * 0.1));
        // client-selected sample: spread across departments (round-robin by dept).
        const byDept = new Map<string, typeof employees>();
        employees.forEach((e) => { const a = byDept.get(e.department) || []; a.push(e); byDept.set(e.department, a); });
        const sample: typeof employees = [];
        let added = true;
        while (sample.length < sampleSize && added) {
          added = false;
          for (const arr of byDept.values()) { if (arr.length) { sample.push(arr.shift()!); added = true; if (sample.length >= sampleSize) break; } }
        }
        const nGroups = Math.max(3, Math.round(sample.length / 9));
        const facilitators = ["L. Fernandes (L&D)", "P. Okafor (L&D)", "R. Mehta (L&D)"];
        const groups = [];
        for (let i = 0; i < nGroups; i++) {
          const g = await prisma.focusGroup.create({ data: { organisationId: org.id, name: `Group ${i + 1}`, facilitatorName: facilitators[i % facilitators.length], location: `Site ${String.fromCharCode(65 + (i % 3))} · Meeting Room ${i + 1}`, status: "scheduled" } });
          groups.push(g);
        }
        // round-robin sample into groups (keeps them mixed).
        for (let i = 0; i < sample.length; i++) {
          const e = sample[i]; const g = groups[i % groups.length];
          await prisma.fGParticipant.create({ data: { focusGroupId: g.id, employeeId: e.id, name: e.fullName, department: e.department, role: e.jobRole } });
        }
        await logActivity({ actor: user, category: "Focus Groups", action: `Set up ${groups.length} focus groups with ${sample.length} participants (client-selected sample)`, entityType: "Organisation", entityId: org.id });
        return NextResponse.json({ ok: true, groups: groups.length, participants: sample.length });
      }
      case "addParticipant": {
        await prisma.fGParticipant.create({ data: { focusGroupId: S("focusGroupId"), name: S("name"), department: S("department") || null, role: S("role") || null } });
        return NextResponse.json({ ok: true });
      }
      case "addObservation": {
        const { type, key } = await resolveItem(org.id, S("linkedItemName"));
        await prisma.observation.create({ data: { organisationId: org.id, focusGroupId: S("focusGroupId") || null, linkedItemName: S("linkedItemName"), linkedItemType: type, linkedItemKey: key, direction: S("direction") || "Gap", rootCause: S("rootCause") || "Skill / knowledge", severity: S("severity") || "Medium", note: S("note"), source: "manual" } });
        return NextResponse.json({ ok: true });
      }
      case "deleteObservation": {
        await prisma.observation.delete({ where: { id: S("observationId") } });
        return NextResponse.json({ ok: true });
      }
      case "updateTheme": {
        const data: Record<string, unknown> = {};
        for (const f of ["direction", "severity", "rootCause", "surveyRelation", "surveyFinding", "linkedItemName", "affected", "status"]) if (p[f] !== undefined) data[f] = p[f];
        const theme = await prisma.theme.update({ where: { id: S("themeId") }, data });
        await logActivity({ actor: user, category: "Focus Groups", action: `Updated theme "${theme.name}"${data.surveyRelation ? ` → ${data.surveyRelation}` : ""}`, entityType: "Theme", entityId: theme.id });
        return NextResponse.json({ ok: true });
      }
      case "confirmTheme": {
        const theme = await prisma.theme.update({ where: { id: S("themeId") }, data: { status: "confirmed" } });
        await logActivity({ actor: user, category: "Focus Groups", action: `Confirmed theme "${theme.name}"`, entityType: "Theme", entityId: theme.id });
        return NextResponse.json({ ok: true });
      }
      case "deleteTheme": {
        await prisma.theme.delete({ where: { id: S("themeId") } });
        return NextResponse.json({ ok: true });
      }
      default:
        return NextResponse.json({ error: "Unknown action" }, { status: 400 });
    }
  });
}

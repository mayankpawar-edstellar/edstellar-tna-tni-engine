import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db/prisma";
import { requireApiUser, handle } from "@/lib/api";
import { assertCan } from "@/lib/auth/scope";
import { getActiveOrg } from "@/lib/org";
import { logActivity } from "@/lib/activity";
import { logAiAction } from "@/lib/ai/governance";
import { notify } from "@/lib/notify";

// Focus-group management (BRD §6.6, prototype v2.0): size + create groups from the uploaded
// participant list, adjust and save them for scheduling, schedule + invite each group, capture
// structured observations, and confirm / triangulate themes. fgd.manage is Facilitator-only for
// mutations (BRD §11.3).
const schema = z.object({ action: z.string() }).passthrough();

async function resolveItem(organisationId: string, name: string): Promise<{ type: string; key: string | null }> {
  if (!name || name.toLowerCase() === "net-new") return { type: "net-new", key: null };
  const skill = await prisma.skill.findFirst({ where: { organisationId, name: { equals: name }, retired: false } });
  if (skill) return { type: "skill", key: skill.id };
  const comp = await prisma.competency.findFirst({ where: { organisationId, name: { equals: name }, retired: false } });
  if (comp) return { type: "competency", key: comp.id };
  return { type: "net-new", key: null };
}

/** A group is scheduled once date, time and location are set (facilitators are optional). */
function scheduledStatus(g: { scheduledAt: Date | null; scheduledTime: string | null; location: string | null; status: string }) {
  if (g.status === "invited" || g.status === "done") return g.status;
  return g.scheduledAt && g.scheduledTime && g.location ? "scheduled" : "draft";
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
    const rosterWhere = { OR: [{ organisationId: org.id }, { focusGroup: { organisationId: org.id } }] };
    const unsave = () => prisma.organisation.update({ where: { id: org.id }, data: { fgdGroupsSavedAt: null } });

    switch (p.action) {
      // ---------------------------------------------------------------- groups
      case "createGroups": {
        // Deal everyone in the uploaded list into N groups: ordered by department, then
        // round-robin, so every group is evenly sized and cross-functional.
        const roster = await prisma.fGParticipant.findMany({ where: rosterWhere, orderBy: { name: "asc" } });
        if (!roster.length) return NextResponse.json({ error: "Upload the focus-group participant list first." }, { status: 400 });
        const n = Math.max(1, Math.min(roster.length, Math.round(Number(p.count) || 1)));
        const oldIds = (await prisma.focusGroup.findMany({ where: { organisationId: org.id }, select: { id: true } })).map((g) => g.id);
        const obs = oldIds.length ? await prisma.observation.count({ where: { focusGroupId: { in: oldIds } } }) : 0;
        if (obs > 0 && p.confirm !== true) return NextResponse.json({ error: `Recreating the groups removes their ${obs} captured observation${obs > 1 ? "s" : ""}.`, needsConfirm: true }, { status: 409 });

        // Detach participants first so the cascade on the old groups doesn't delete them.
        await prisma.fGParticipant.updateMany({ where: rosterWhere, data: { focusGroupId: null, organisationId: org.id } });
        await prisma.focusGroup.deleteMany({ where: { organisationId: org.id } });
        const groups: { id: string }[] = [];
        for (let i = 0; i < n; i++) groups.push(await prisma.focusGroup.create({ data: { organisationId: org.id, name: `Group ${i + 1}`, status: "draft" } }));
        const order = [...roster].sort((a, b) => (a.department ?? "").localeCompare(b.department ?? ""));
        const buckets = new Map<string, string[]>();
        order.forEach((r, k) => { const gid = groups[k % n].id; buckets.set(gid, [...(buckets.get(gid) ?? []), r.id]); });
        for (const [gid, ids] of buckets) await prisma.fGParticipant.updateMany({ where: { id: { in: ids } }, data: { focusGroupId: gid } });
        await unsave();
        await logActivity({ actor: user, category: "Focus Groups", action: `Created ${n} groups from ${roster.length} uploaded participants`, entityType: "Organisation", entityId: org.id });
        return NextResponse.json({ ok: true, groups: n });
      }
      case "assignParticipant": {
        const gid = S("focusGroupId");
        if (gid) {
          const g = await prisma.focusGroup.findFirst({ where: { id: gid, organisationId: org.id } });
          if (!g) return NextResponse.json({ error: "Unknown group." }, { status: 404 });
        }
        await prisma.fGParticipant.update({ where: { id: S("participantId") }, data: { focusGroupId: gid || null, organisationId: org.id } });
        await unsave();
        return NextResponse.json({ ok: true });
      }
      case "removeParticipant": {
        await prisma.fGParticipant.delete({ where: { id: S("participantId") } });
        await unsave();
        return NextResponse.json({ ok: true });
      }
      case "saveGroups": {
        const count = await prisma.focusGroup.count({ where: { organisationId: org.id } });
        if (!count) return NextResponse.json({ error: "Create the groups first." }, { status: 400 });
        const people = await prisma.fGParticipant.count({ where: { focusGroup: { organisationId: org.id } } });
        await prisma.organisation.update({ where: { id: org.id }, data: { fgdGroupsSavedAt: new Date() } });
        await logActivity({ actor: user, category: "Focus Groups", action: `Saved ${count} groups (${people} participants) for scheduling`, entityType: "Organisation", entityId: org.id });
        return NextResponse.json({ ok: true });
      }

      // ---------------------------------------------------------------- schedule & invite
      case "scheduleGroup": {
        const g = await prisma.focusGroup.findFirst({ where: { id: S("focusGroupId"), organisationId: org.id } });
        if (!g) return NextResponse.json({ error: "Unknown group." }, { status: 404 });
        const data: Record<string, unknown> = {};
        if (p.date !== undefined) data.scheduledAt = S("date") ? new Date(S("date") + "T00:00:00Z") : null;
        if (p.time !== undefined) data.scheduledTime = S("time") || null;
        if (p.location !== undefined) data.location = S("location").trim() || null;
        if (p.facilitatorName !== undefined) data.facilitatorName = S("facilitatorName").trim() || null;
        if (p.coFacilitatorName !== undefined) data.coFacilitatorName = S("coFacilitatorName").trim() || null;
        const next = { ...g, ...data } as typeof g;
        data.status = scheduledStatus(next);
        await prisma.focusGroup.update({ where: { id: g.id }, data });
        return NextResponse.json({ ok: true, status: data.status });
      }
      case "inviteGroup":
      case "inviteAll": {
        const where = p.action === "inviteGroup" ? { id: S("focusGroupId"), organisationId: org.id } : { organisationId: org.id };
        const groups = await prisma.focusGroup.findMany({ where, include: { participants: true } });
        const ready = groups.filter((g) => g.scheduledAt && g.scheduledTime && g.location);
        if (!ready.length) return NextResponse.json({ error: "Set the date, time and location before sending invites." }, { status: 400 });
        let total = 0;
        for (const g of ready) {
          const empIds = g.participants.map((x) => x.employeeId).filter((x): x is string => !!x);
          const users = empIds.length ? await prisma.user.findMany({ where: { employeeId: { in: empIds } }, select: { id: true } }) : [];
          const when = `${g.scheduledAt!.toISOString().slice(0, 10)} · ${g.scheduledTime}`;
          await notify({
            event: "fgd.invite", channel: "email",
            title: `You're invited to a focus group — ${g.name}`,
            body: `You've been selected for a 60-minute focus group as part of the ${org.cycleName ?? "skills"} review. When: ${when}. Where: ${g.location} (in person). Facilitator: ${[g.facilitatorName, g.coFacilitatorName].filter(Boolean).join(" & ") || "TBC"}. No preparation needed.`,
            recipientIds: users.map((u) => u.id), recipientRoles: ["FACILITATOR"],
            payload: { focusGroupId: g.id, participants: g.participants.map((x) => x.name) },
          });
          await prisma.focusGroup.update({ where: { id: g.id }, data: { status: "invited", invitedAt: new Date() } });
          total += g.participants.length;
        }
        await logActivity({ actor: user, category: "Focus Groups", action: p.action === "inviteGroup" ? `Sent invite emails to ${total} members of ${ready[0].name}` : `Sent invite emails to ${total} participants across ${ready.length} scheduled groups`, entityType: "Organisation", entityId: org.id });
        return NextResponse.json({ ok: true, invited: total, groups: ready.length, skipped: groups.length - ready.length });
      }

      // ---------------------------------------------------------------- observations
      case "addObservation": {
        const name = S("linkedItemName");
        if (!name || !S("note").trim()) return NextResponse.json({ error: "Item and note are required." }, { status: 400 });
        const { type, key } = await resolveItem(org.id, name);
        const fromAi = p.fromAi === true;
        await prisma.observation.create({ data: { organisationId: org.id, focusGroupId: S("focusGroupId") || null, linkedItemName: name, linkedItemType: type, linkedItemKey: key, direction: S("direction") || "Gap", rootCause: S("rootCause") || "Skill / knowledge", severity: S("severity") || "Medium", note: S("note").trim(), source: fromAi ? "ai" : "manual" } });
        // AI audit (BRD §10.4): an accepted AI draft is Accept, an edited one Modify; a hand-logged one Manual.
        if (fromAi) await logAiAction({ actor: user, step: "Focus-group synthesis", action: p.modified === true ? "Modify" : "Accept", detail: `observation "${name}"` });
        return NextResponse.json({ ok: true });
      }
      case "acceptObservations": {
        // Accept-all for AI-extracted drafts: one audit entry for the batch.
        const items = Array.isArray(p.items) ? (p.items as Record<string, string>[]) : [];
        for (const o of items) {
          if (!o.linkedItemName || !o.note) continue;
          const { type, key } = await resolveItem(org.id, o.linkedItemName);
          await prisma.observation.create({ data: { organisationId: org.id, focusGroupId: S("focusGroupId") || null, linkedItemName: o.linkedItemName, linkedItemType: type, linkedItemKey: key, direction: o.direction || "Gap", rootCause: o.rootCause || "Skill / knowledge", severity: o.severity || "Medium", note: o.note, source: "ai" } });
        }
        await logAiAction({ actor: user, step: "Focus-group synthesis", action: "Accept", detail: `accepted ${items.length} extracted observations` });
        return NextResponse.json({ ok: true, created: items.length });
      }
      case "updateObservation": {
        const o = await prisma.observation.findFirst({ where: { id: S("observationId"), organisationId: org.id } });
        if (!o) return NextResponse.json({ error: "Unknown observation." }, { status: 404 });
        const data: Record<string, unknown> = {};
        for (const f of ["direction", "rootCause", "severity", "note"]) if (typeof p[f] === "string") data[f] = p[f];
        if (S("linkedItemName")) {
          const { type, key } = await resolveItem(org.id, S("linkedItemName"));
          Object.assign(data, { linkedItemName: S("linkedItemName"), linkedItemType: type, linkedItemKey: key });
        }
        await prisma.observation.update({ where: { id: o.id }, data });
        if (o.source === "ai") await logAiAction({ actor: user, step: "Focus-group synthesis", action: "Modify", detail: `edited AI observation "${o.linkedItemName}"` });
        return NextResponse.json({ ok: true });
      }
      case "deleteObservation": {
        await prisma.observation.deleteMany({ where: { id: S("observationId"), organisationId: org.id } });
        return NextResponse.json({ ok: true });
      }

      // ---------------------------------------------------------------- themes
      case "addTheme": {
        // Manual theme (the No-AI / Manual path for synthesis).
        const name = S("name").trim();
        if (!name) return NextResponse.json({ error: "Theme name is required." }, { status: 400 });
        const item = S("linkedItemName") || "net-new";
        const { type, key } = await resolveItem(org.id, item);
        const t = await prisma.theme.create({ data: { organisationId: org.id, name, linkedItemType: type, linkedItemKey: key, linkedItemName: item, direction: S("direction") || "Gap", severity: S("severity") || "Medium", rootCause: S("rootCause") || "Skill / knowledge", surveyRelation: S("surveyRelation") || (type === "net-new" ? "Extends" : null), surveyFinding: S("surveyFinding") || null, evidenceJson: S("evidence") ? JSON.stringify([S("evidence")]) : null, status: "draft" } });
        await logActivity({ actor: user, category: "Focus Groups", action: `Added theme "${t.name}" manually`, entityType: "Theme", entityId: t.id });
        await logAiAction({ actor: user, step: "Focus-group synthesis", action: "Manual", detail: `theme "${t.name}"`, entityType: "Theme", entityId: t.id });
        return NextResponse.json({ ok: true, id: t.id });
      }
      case "updateTheme": {
        const data: Record<string, unknown> = {};
        for (const f of ["direction", "severity", "rootCause", "surveyRelation", "surveyFinding", "linkedItemName", "affected", "status"]) if (p[f] !== undefined) data[f] = p[f];
        const theme = await prisma.theme.update({ where: { id: S("themeId") }, data });
        await logActivity({ actor: user, category: "Focus Groups", action: `Updated theme "${theme.name}"${data.surveyRelation ? ` → ${data.surveyRelation}` : ""}`, entityType: "Theme", entityId: theme.id });
        await logAiAction({ actor: user, step: "Focus-group synthesis", action: "Modify", detail: `theme "${theme.name}"`, entityType: "Theme", entityId: theme.id });
        return NextResponse.json({ ok: true });
      }
      case "confirmTheme": {
        const theme = await prisma.theme.update({ where: { id: S("themeId") }, data: { status: "confirmed" } });
        await logActivity({ actor: user, category: "Focus Groups", action: `Confirmed theme "${theme.name}"`, entityType: "Theme", entityId: theme.id });
        await logAiAction({ actor: user, step: "Focus-group synthesis", action: "Accept", detail: `confirmed theme "${theme.name}"`, entityType: "Theme", entityId: theme.id });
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

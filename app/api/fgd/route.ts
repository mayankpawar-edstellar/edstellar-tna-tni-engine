import { focusGroupsOff, FOCUS_GROUPS_OFF_MSG } from "@/lib/settings";
import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db/prisma";
import { requireApiUser, handle } from "@/lib/api";
import { assertCan } from "@/lib/auth/scope";
import { getActiveOrg } from "@/lib/org";
import { logActivity } from "@/lib/activity";
import { logAiAction } from "@/lib/ai/governance";
import { notify } from "@/lib/notify";
import { getOrgSettings, updateOrgSettings } from "@/lib/settings";
import { cohortLoader } from "@/lib/fgd/cohort";
import {
  DEFAULT_PARTICIPANT_ROLE, DEFAULT_TARGET_SIZE, DIRECTIONS, SEVERITIES, VERDICTS, isEmail, mergeInvite, namesIn, normRootCause, sameItem,
} from "@/lib/fgd/rules";
import { getT } from "@/lib/i18n/server";

// AI calls / bulk work can run for minutes; serverless hosts (Vercel) cut functions off at this limit.
export const maxDuration = 300;

// Focus-group management (BRD v2.1 §6.6): participant intake (manual entry here; bulk upload in
// ./participants), group assignment + Auto-fill, groups & schedule, invites, observation capture and
// theme triangulation / Reclassify. fgd.manage mutations: Facilitator and Programme Admin.
const schema = z.object({ action: z.string() }).passthrough();

async function resolveItem(organisationId: string, name: string): Promise<{ type: string; key: string | null }> {
  if (!name || name.toLowerCase() === "net-new") return { type: "net-new", key: null };
  const skill = await prisma.skill.findFirst({ where: { organisationId, name: { equals: name }, retired: false } });
  if (skill) return { type: "skill", key: skill.id };
  const comp = await prisma.competency.findFirst({ where: { organisationId, name: { equals: name }, retired: false } });
  if (comp) return { type: "competency", key: comp.id };
  return { type: "net-new", key: null };
}

const pickOf = <T extends string>(v: unknown, allowed: readonly T[], d: T): T => (allowed as readonly string[]).includes(v as string) ? (v as T) : d;
const list = (v: unknown): string[] => Array.isArray(v) ? [...new Set(v.map((x) => String(x).trim()).filter(Boolean))] : [];

export async function POST(req: Request) {
  const t = await getT();
  return handle(async () => {
    const user = await requireApiUser();
    assertCan(user, "fgd.manage", "E"); // Facilitator or Programme Admin
    const org = await getActiveOrg();
    if (!org) return NextResponse.json({ error: t("No cycle.") }, { status: 400 });
    if (await focusGroupsOff(org.id)) return NextResponse.json({ error: t(FOCUS_GROUPS_OFF_MSG) }, { status: 409 });

    const parsed = schema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: t("Invalid request") }, { status: 400 });
    const p = parsed.data as Record<string, unknown>;
    const S = (k: string) => (typeof p[k] === "string" ? (p[k] as string) : "");
    const rosterWhere = { OR: [{ organisationId: org.id }, { focusGroup: { organisationId: org.id } }] };
    const groupOf = (id: string) => prisma.focusGroup.findFirst({ where: { id, organisationId: org.id } });
    const rosterNames = async () => (await prisma.fGParticipant.findMany({ where: rosterWhere, select: { name: true } })).map((r) => r.name);
    /** Observations are editable / deletable until synthesis: once a theme covers their item they are locked. */
    const lockedBy = async (o: { linkedItemName: string; linkedItemType: string }) =>
      (await prisma.theme.findMany({ where: { organisationId: org.id }, select: { name: true, linkedItemName: true, linkedItemType: true } })).find((t) => sameItem(o, t));
    const noNames = async (note: string) => {
      const hits = namesIn(note, await rosterNames());
      return hits.length ? t("Evidence notes must not contain personal names (found: {names}).", { names: hits.join(", ") }) : null;
    };

    switch (p.action) {
      // ---------------------------------------------------------------- participants
      case "addParticipant": {
        // Manual entry: Name mandatory (rejected without), Department from the org pick-list, Role
        // optional (defaults to "Participant"), Email mandatory for invitation. Starts unassigned.
        const name = S("name").trim(), email = S("email").trim();
        if (!name) return NextResponse.json({ error: t("Name is required — a participant without a name can't be added.") }, { status: 400 });
        if (!email) return NextResponse.json({ error: t("Email is required so the participant can be invited.") }, { status: 400 });
        if (!isEmail(email)) return NextResponse.json({ error: t("\"{email}\" is not a valid email address.", { email }) }, { status: 400 });
        const dup = await prisma.fGParticipant.findFirst({ where: { AND: [rosterWhere, { email: { equals: email, mode: "insensitive" } }] } });
        if (dup) return NextResponse.json({ error: t("{name} is already listed with {email}.", { name: dup.name, email }) }, { status: 409 });
        const emp = await prisma.employee.findFirst({ where: { organisationId: org.id, OR: [{ workEmail: { equals: email, mode: "insensitive" } }, { fullName: { equals: name, mode: "insensitive" } }] }, select: { id: true, jobLevel: true, department: true } });
        const row = await prisma.fGParticipant.create({
          data: { organisationId: org.id, focusGroupId: null, employeeId: emp?.id ?? null, name, email, department: S("department").trim() || emp?.department || null, role: S("role").trim() || DEFAULT_PARTICIPANT_ROLE, jobLevel: emp?.jobLevel ?? null },
        });
        await logActivity({ actor: user, category: "Focus Groups", action: `Added focus-group participant ${name} (manual entry)`, entityType: "FGParticipant", entityId: row.id });
        return NextResponse.json({ ok: true, id: row.id });
      }
      case "addEmployees": {
        // Pick from the employee list: each selected employee is added once (already-listed people,
        // matched by employee link or email, are skipped). Starts unassigned, like the other intake paths.
        const ids = list(p.employeeIds);
        if (!ids.length) return NextResponse.json({ error: t("Select at least one employee.") }, { status: 400 });
        const emps = await prisma.employee.findMany({ where: { organisationId: org.id, active: true, id: { in: ids } }, select: { id: true, fullName: true, workEmail: true, department: true, jobLevel: true, jobRole: true } });
        const existing = await prisma.fGParticipant.findMany({ where: rosterWhere, select: { employeeId: true, email: true } });
        const seenEmp = new Set(existing.map((e) => e.employeeId).filter(Boolean));
        const seenEmail = new Set(existing.map((e) => (e.email ?? "").toLowerCase()).filter(Boolean));
        const fresh = emps.filter((e) => !seenEmp.has(e.id) && !(e.workEmail && seenEmail.has(e.workEmail.toLowerCase())));
        if (!fresh.length) return NextResponse.json({ error: t("Every selected employee is already listed.") }, { status: 409 });
        await prisma.fGParticipant.createMany({
          data: fresh.map((e) => ({
            organisationId: org.id, focusGroupId: null, employeeId: e.id, name: e.fullName, email: e.workEmail && isEmail(e.workEmail) ? e.workEmail : null,
            department: e.department, jobLevel: e.jobLevel, role: e.jobRole || DEFAULT_PARTICIPANT_ROLE,
          })),
        });
        await logActivity({ actor: user, category: "Focus Groups", action: `Added ${fresh.length} focus-group participant${fresh.length > 1 ? "s" : ""} from the employee list`, entityType: "Organisation", entityId: org.id });
        return NextResponse.json({ ok: true, added: fresh.length, skipped: ids.length - fresh.length });
      }
      case "assignParticipant": {
        const gid = S("focusGroupId");
        if (gid && !(await groupOf(gid))) return NextResponse.json({ error: t("Unknown group.") }, { status: 404 });
        const row = await prisma.fGParticipant.findFirst({ where: { AND: [rosterWhere, { id: S("participantId") }] } });
        if (!row) return NextResponse.json({ error: t("Unknown participant.") }, { status: 404 });
        await prisma.fGParticipant.update({ where: { id: row.id }, data: { focusGroupId: gid || null, organisationId: org.id } });
        return NextResponse.json({ ok: true });
      }
      case "removeParticipant": {
        await prisma.fGParticipant.deleteMany({ where: { AND: [rosterWhere, { id: S("participantId") }] } });
        return NextResponse.json({ ok: true });
      }
      case "autoFill": {
        // "Auto-fill N remaining (mixed)": deal ONLY the unassigned participants across the existing
        // groups — each goes to the smallest group, preferring one without their department yet — so
        // groups stay balanced and cross-functional. Manual assignments are never touched.
        const groups = await prisma.focusGroup.findMany({ where: { organisationId: org.id }, select: { id: true } });
        if (!groups.length) return NextResponse.json({ error: t("Add a group first.") }, { status: 400 });
        const roster = await prisma.fGParticipant.findMany({ where: rosterWhere, select: { id: true, department: true, focusGroupId: true } });
        const todo = roster.filter((r) => !r.focusGroupId).sort((a, b) => (a.department ?? "").localeCompare(b.department ?? ""));
        if (!todo.length) return NextResponse.json({ ok: true, assigned: 0 });
        const size = new Map(groups.map((g) => [g.id, 0]));
        const depts = new Map(groups.map((g) => [g.id, new Map<string, number>()]));
        for (const r of roster) if (r.focusGroupId && size.has(r.focusGroupId)) {
          size.set(r.focusGroupId, size.get(r.focusGroupId)! + 1);
          const d = depts.get(r.focusGroupId)!; d.set(r.department ?? "", (d.get(r.department ?? "") ?? 0) + 1);
        }
        const buckets = new Map<string, string[]>();
        let rr = 0;
        for (const r of todo) {
          const dep = r.department ?? "";
          const ranked = groups.map((g, i) => ({ id: g.id, i, n: size.get(g.id)!, same: depts.get(g.id)!.get(dep) ?? 0 }))
            .sort((a, b) => a.n - b.n || a.same - b.same || ((a.i - rr + groups.length) % groups.length) - ((b.i - rr + groups.length) % groups.length));
          const gid = ranked[0].id;
          rr = (ranked[0].i + 1) % groups.length;
          size.set(gid, size.get(gid)! + 1);
          depts.get(gid)!.set(dep, (depts.get(gid)!.get(dep) ?? 0) + 1);
          buckets.set(gid, [...(buckets.get(gid) ?? []), r.id]);
        }
        for (const [gid, ids] of buckets) await prisma.fGParticipant.updateMany({ where: { id: { in: ids }, focusGroupId: null }, data: { focusGroupId: gid, organisationId: org.id } });
        await logActivity({ actor: user, category: "Focus Groups", action: `Auto-filled ${todo.length} unassigned participants across ${groups.length} groups (mixed)`, entityType: "Organisation", entityId: org.id });
        return NextResponse.json({ ok: true, assigned: todo.length });
      }
      case "setTargetSize": {
        const n = Math.max(2, Math.min(50, Math.round(Number(p.targetSize) || DEFAULT_TARGET_SIZE)));
        const s = await getOrgSettings(org.id);
        await updateOrgSettings(org.id, { fgd: { ...s.fgd, targetSize: n } as typeof s.fgd }, user);
        return NextResponse.json({ ok: true, targetSize: n });
      }

      // ---------------------------------------------------------------- groups & schedule
      case "addGroup":
      case "createGroups": {
        // "+ Add group" (one), or createGroups {count}: add groups up to the count. Additive — existing
        // groups, members and observations are never removed.
        const existing = await prisma.focusGroup.findMany({ where: { organisationId: org.id }, select: { name: true } });
        const used = new Set(existing.map((g) => +(g.name.match(/\d+/)?.[0] ?? 0)));
        const want = p.action === "addGroup" ? 1 : Math.max(0, Math.min(50, Math.round(Number(p.count) || 0)) - existing.length);
        const made: string[] = [];
        for (let k = 1; made.length < want; k++) {
          if (used.has(k)) continue;
          const g = await prisma.focusGroup.create({ data: { organisationId: org.id, name: `Group ${k}`, status: "Scheduled" } });
          made.push(g.id); used.add(k);
        }
        if (made.length) await logActivity({ actor: user, category: "Focus Groups", action: `Added ${made.length} focus group${made.length > 1 ? "s" : ""}`, entityType: "Organisation", entityId: org.id });
        return NextResponse.json({ ok: true, ids: made, id: made[0] });
      }
      case "deleteGroup": {
        const g = await prisma.focusGroup.findFirst({ where: { id: S("focusGroupId"), organisationId: org.id }, include: { _count: { select: { participants: true, observations: true } } } });
        if (!g) return NextResponse.json({ error: t("Unknown group.") }, { status: 404 });
        if (g._count.participants || g._count.observations) return NextResponse.json({ error: t("Only an empty group (no members, no observations) can be removed.") }, { status: 400 });
        await prisma.focusGroup.delete({ where: { id: g.id } });
        await logActivity({ actor: user, category: "Focus Groups", action: `Removed empty ${g.name}`, entityType: "FocusGroup", entityId: g.id });
        return NextResponse.json({ ok: true });
      }
      case "scheduleGroup": {
        const g = await groupOf(S("focusGroupId"));
        if (!g) return NextResponse.json({ error: t("Unknown group.") }, { status: 404 });
        const data: Record<string, unknown> = {};
        if (p.date !== undefined) data.scheduledAt = S("date") ? new Date(S("date") + "T00:00:00Z") : null;
        if (p.time !== undefined) data.scheduledTime = S("time") || null;
        if (p.location !== undefined) data.location = S("location").trim() || null;
        if (p.facilitatorName !== undefined) data.facilitatorName = S("facilitatorName").trim() || null;
        if (p.coFacilitatorName !== undefined) data.coFacilitatorName = S("coFacilitatorName").trim() || null;
        await prisma.focusGroup.update({ where: { id: g.id }, data });
        return NextResponse.json({ ok: true });
      }
      case "markDone": {
        const g = await groupOf(S("focusGroupId"));
        if (!g) return NextResponse.json({ error: t("Unknown group.") }, { status: 404 });
        const status = p.done === false ? (g.invitedAt ? "Invited" : "Scheduled") : "Done";
        await prisma.focusGroup.update({ where: { id: g.id }, data: { status } });
        await logActivity({ actor: user, category: "Focus Groups", action: `${g.name} marked ${status}`, entityType: "FocusGroup", entityId: g.id, before: g.status, after: status });
        return NextResponse.json({ ok: true, status });
      }
      case "saveInviteTemplate": {
        // "Edit template": stored in OrgSettings.fgd (audited by updateOrgSettings, actor = facilitator).
        const template = S("template");
        if (template.trim().length < 20) return NextResponse.json({ error: t("The invite template is too short.") }, { status: 400 });
        const s = await getOrgSettings(org.id);
        const duration = p.durationMinutes !== undefined ? Math.max(15, Math.min(480, Math.round(Number(p.durationMinutes) || s.fgd.durationMinutes))) : s.fgd.durationMinutes;
        await updateOrgSettings(org.id, { fgd: { ...s.fgd, inviteTemplate: template, durationMinutes: duration } }, user);
        return NextResponse.json({ ok: true });
      }
      case "inviteGroup":
      case "sendInvites":
      case "inviteAll": {
        // Send / Resend invites: one email per member, merging the session details into the template.
        // Members without an email can't be invited — they're listed back. Linked users are notified
        // through NotifyEngine; participants without an account get an email delivery record.
        const where = p.action === "inviteAll" ? { organisationId: org.id, status: { not: "Done" } } : { id: S("focusGroupId"), organisationId: org.id };
        const groups = await prisma.focusGroup.findMany({ where, include: { participants: { orderBy: { name: "asc" } } } });
        if (!groups.length) return NextResponse.json({ error: t("Unknown group.") }, { status: 404 });
        const ready = groups.filter((g) => g.scheduledAt && g.scheduledTime && g.location && g.participants.length);
        if (!ready.length) return NextResponse.json({ error: t("Set the date, time and location (and assign members) before sending invites.") }, { status: 400 });
        const settings = await getOrgSettings(org.id);
        const cycle = org.cycleName ?? "skills";
        let sent = 0;
        const noEmail: string[] = [];
        for (const g of ready) {
          const people = g.participants;
          const withEmail = people.filter((x) => x.email && isEmail(x.email));
          people.filter((x) => !(x.email && isEmail(x.email))).forEach((x) => noEmail.push(x.name));
          const empIds = withEmail.map((x) => x.employeeId).filter((x): x is string => !!x);
          const emails = withEmail.map((x) => x.email!.toLowerCase());
          const users = await prisma.user.findMany({ where: { status: { not: "Deactivated" }, OR: [{ employeeId: { in: empIds } }, { email: { in: emails, mode: "insensitive" } }] }, select: { id: true, employeeId: true, email: true } });
          const date = g.scheduledAt!.toISOString().slice(0, 10);
          const facilitator = [g.facilitatorName, g.coFacilitatorName].filter(Boolean).join(" & ");
          const title = `You're invited to a focus group — ${g.name}`;
          for (const m of withEmail) {
            const body = mergeInvite(settings.fgd.inviteTemplate, { name: m.name, cycle, duration: settings.fgd.durationMinutes, date, time: g.scheduledTime ?? "", location: g.location ?? "", facilitator });
            const u = users.find((x) => (m.employeeId && x.employeeId === m.employeeId) || x.email.toLowerCase() === m.email!.toLowerCase());
            const payload = { focusGroupId: g.id, participantId: m.id, to: m.email, name: m.name, resend: !!g.invitedAt };
            if (u) {
              await notify({ event: "fgd.invite", channel: "email", title, body, recipientIds: [u.id], payload, link: "fgd" });
            } else {
              // No platform account: record the email delivery addressed to the participant.
              await prisma.notification.create({ data: { event: "fgd.invite", channel: "email", title, body, payloadJson: JSON.stringify(payload) } });
            }
            sent++;
          }
          if (withEmail.length) await prisma.focusGroup.update({ where: { id: g.id }, data: { status: "Invited", invitedAt: new Date() } });
          await logActivity({ actor: user, category: "Focus Groups", action: `${g.invitedAt ? "Resent" : "Sent"} invites to ${withEmail.length} of ${people.length} members of ${g.name}`, entityType: "FocusGroup", entityId: g.id });
        }
        return NextResponse.json({ ok: true, invited: sent, groups: ready.length, skipped: groups.length - ready.length, noEmail });
      }

      // ---------------------------------------------------------------- observations
      case "addObservation": {
        const name = S("linkedItemName");
        const note = S("note").trim();
        if (!name || !note) return NextResponse.json({ error: t("Skill / competency and evidence note are required.") }, { status: 400 });
        const g = await groupOf(S("focusGroupId"));
        if (!g) return NextResponse.json({ error: t("Observations are captured per group — choose a group.") }, { status: 400 });
        const bad = await noNames(note);
        if (bad) return NextResponse.json({ error: bad }, { status: 400 });
        const { type, key } = await resolveItem(org.id, name);
        const fromAi = p.fromAi === true;
        await prisma.observation.create({ data: { organisationId: org.id, focusGroupId: g.id, linkedItemName: name, linkedItemType: type, linkedItemKey: key, direction: pickOf(p.direction, DIRECTIONS, "Gap"), rootCause: normRootCause(S("rootCause")), severity: pickOf(p.severity, SEVERITIES, "Medium"), note, source: fromAi ? "ai" : "manual" } });
        // AI audit (BRD §10.4): an accepted AI draft is Accept, an edited one Modify; a hand-logged one Manual.
        if (fromAi) await logAiAction({ actor: user, step: "Focus-group note extraction", action: p.modified === true ? "Modify" : "Accept", detail: `observation "${name}" (${g.name})` });
        return NextResponse.json({ ok: true });
      }
      case "acceptObservations": {
        // "Accept all" for the remaining AI drafts: one audit entry for the batch.
        const g = await groupOf(S("focusGroupId"));
        if (!g) return NextResponse.json({ error: t("Observations are captured per group — choose a group.") }, { status: 400 });
        const items = (Array.isArray(p.items) ? (p.items as Record<string, unknown>[]) : []).filter((o) => typeof o.linkedItemName === "string" && typeof o.note === "string" && (o.note as string).trim());
        const names = await rosterNames();
        const named = items.map((o) => namesIn(o.note as string, names)).flat();
        if (named.length) return NextResponse.json({ error: t("Evidence notes must not contain personal names (found: {names}). Modify those drafts first.", { names: [...new Set(named)].join(", ") }) }, { status: 400 });
        for (const o of items) {
          const { type, key } = await resolveItem(org.id, o.linkedItemName as string);
          await prisma.observation.create({ data: { organisationId: org.id, focusGroupId: g.id, linkedItemName: o.linkedItemName as string, linkedItemType: type, linkedItemKey: key, direction: pickOf(o.direction, DIRECTIONS, "Gap"), rootCause: normRootCause(o.rootCause as string), severity: pickOf(o.severity, SEVERITIES, "Medium"), note: (o.note as string).trim(), source: "ai" } });
        }
        await logAiAction({ actor: user, step: "Focus-group note extraction", action: "Accept", detail: `accepted ${items.length} extracted observations (${g.name})` });
        return NextResponse.json({ ok: true, created: items.length });
      }
      case "updateObservation": {
        const o = await prisma.observation.findFirst({ where: { id: S("observationId"), organisationId: org.id } });
        if (!o) return NextResponse.json({ error: t("Unknown observation.") }, { status: 404 });
        const lock = await lockedBy(o);
        if (lock) return NextResponse.json({ error: t("This observation has been synthesised into the theme \"{name}\" and can no longer be edited.", { name: lock.name }) }, { status: 409 });
        const data: Record<string, unknown> = {};
        if (typeof p.direction === "string") data.direction = pickOf(p.direction, DIRECTIONS, o.direction as (typeof DIRECTIONS)[number]);
        if (typeof p.severity === "string") data.severity = pickOf(p.severity, SEVERITIES, o.severity as (typeof SEVERITIES)[number]);
        if (typeof p.rootCause === "string") data.rootCause = normRootCause(S("rootCause"));
        if (typeof p.note === "string") {
          if (!S("note").trim()) return NextResponse.json({ error: t("The evidence note can't be empty.") }, { status: 400 });
          const bad = await noNames(S("note"));
          if (bad) return NextResponse.json({ error: bad }, { status: 400 });
          data.note = S("note").trim();
        }
        if (S("linkedItemName")) {
          const { type, key } = await resolveItem(org.id, S("linkedItemName"));
          Object.assign(data, { linkedItemName: S("linkedItemName"), linkedItemType: type, linkedItemKey: key });
        }
        await prisma.observation.update({ where: { id: o.id }, data });
        if (o.source === "ai") await logAiAction({ actor: user, step: "Focus-group note extraction", action: "Modify", detail: `edited AI observation "${o.linkedItemName}"` });
        return NextResponse.json({ ok: true });
      }
      case "deleteObservation": {
        const o = await prisma.observation.findFirst({ where: { id: S("observationId"), organisationId: org.id } });
        if (!o) return NextResponse.json({ ok: true });
        const lock = await lockedBy(o);
        if (lock) return NextResponse.json({ error: t("This observation has been synthesised into the theme \"{name}\" and can no longer be deleted.", { name: lock.name }) }, { status: 409 });
        await prisma.observation.delete({ where: { id: o.id } });
        return NextResponse.json({ ok: true });
      }

      // ---------------------------------------------------------------- themes
      case "addTheme": {
        // Manual theme (the No-AI / Manual path for synthesis). Cohort derived like AI synthesis.
        const name = S("name").trim();
        if (!name) return NextResponse.json({ error: t("Theme name is required.") }, { status: 400 });
        const item = S("linkedItemName") || "net-new";
        const { type, key } = await resolveItem(org.id, item);
        const cohort = (await cohortLoader(org.id))({ linkedItemName: item, linkedItemType: type });
        const evidence = S("evidence").trim();
        if (evidence) { const bad = await noNames(evidence); if (bad) return NextResponse.json({ error: bad }, { status: 400 }); }
        const created = await prisma.theme.create({
          data: {
            organisationId: org.id, name, linkedItemType: type, linkedItemKey: key, linkedItemName: type === "net-new" ? "net-new" : item,
            direction: pickOf(p.direction, DIRECTIONS, "Gap"), severity: pickOf(p.severity, SEVERITIES, "Medium"), rootCause: normRootCause(S("rootCause")),
            surveyRelation: (VERDICTS as readonly string[]).includes(S("surveyRelation")) ? S("surveyRelation") : type === "net-new" ? "Extends" : null,
            surveyFinding: S("surveyFinding") || null, focusGroupFinding: S("focusGroupFinding").trim() || null,
            evidenceJson: evidence ? JSON.stringify([evidence]) : null, status: "draft",
            affectedDepartmentsJson: JSON.stringify(cohort.departments), affectedRolesJson: JSON.stringify(cohort.roles), affectedLevelsJson: JSON.stringify(cohort.levels),
          },
        });
        await logActivity({ actor: user, category: "Focus Groups", action: `Added theme "${created.name}" manually`, entityType: "Theme", entityId: created.id });
        await logAiAction({ actor: user, step: "Focus-group synthesis", action: "Manual", detail: `theme "${created.name}"`, entityType: "Theme", entityId: created.id });
        return NextResponse.json({ ok: true, id: created.id });
      }
      case "updateTheme": {
        const theme = await prisma.theme.findFirst({ where: { id: S("themeId"), organisationId: org.id } });
        if (!theme) return NextResponse.json({ error: t("Unknown theme.") }, { status: 404 });
        const data: Record<string, unknown> = {};
        // Reclassify: verdict, root cause, severity → reclassified flag + before/after audit.
        const before: Record<string, unknown> = {}, after: Record<string, unknown> = {};
        const re = (field: "surveyRelation" | "rootCause" | "severity", value: string | null) => {
          if ((theme[field] ?? null) === value) return;
          data[field] = value; before[field] = theme[field]; after[field] = value;
        };
        if (p.surveyRelation !== undefined) re("surveyRelation", (VERDICTS as readonly string[]).includes(S("surveyRelation")) ? S("surveyRelation") : null);
        if (p.rootCause !== undefined) re("rootCause", normRootCause(S("rootCause")));
        if (p.severity !== undefined) re("severity", pickOf(p.severity, SEVERITIES, theme.severity as (typeof SEVERITIES)[number]));
        const reclassify = Object.keys(after).length > 0;
        if (reclassify) data.reclassified = true;
        // Other facilitator edits (not a reclassification).
        if (p.surveyFinding !== undefined) data.surveyFinding = S("surveyFinding") || null;
        if (p.focusGroupFinding !== undefined) data.focusGroupFinding = S("focusGroupFinding").trim() || null;
        if (p.affectedDepartments !== undefined) data.affectedDepartmentsJson = JSON.stringify(list(p.affectedDepartments));
        if (p.affectedRoles !== undefined) data.affectedRolesJson = JSON.stringify(list(p.affectedRoles));
        if (p.affectedLevels !== undefined) data.affectedLevelsJson = JSON.stringify(list(p.affectedLevels));
        if (!Object.keys(data).length) return NextResponse.json({ ok: true });
        await prisma.theme.update({ where: { id: theme.id }, data });
        const label: Record<string, string> = { surveyRelation: "verdict", rootCause: "root cause", severity: "severity" };
        if (reclassify) {
          const change = Object.keys(after).map((k) => `${label[k]} ${before[k] ?? "—"} → ${after[k] ?? "—"}`).join("; ");
          await logActivity({ actor: user, category: "Focus Groups", action: `Reclassified theme "${theme.name}": ${change}`, entityType: "Theme", entityId: theme.id, before, after });
          await logAiAction({ actor: user, step: "Focus-group synthesis", action: "Modify", detail: `reclassified theme "${theme.name}"`, entityType: "Theme", entityId: theme.id });
        } else {
          await logActivity({ actor: user, category: "Focus Groups", action: `Updated theme "${theme.name}" (${Object.keys(data).map((k) => k.replace(/Json$/, "")).join(", ")})`, entityType: "Theme", entityId: theme.id });
        }
        return NextResponse.json({ ok: true, reclassified: reclassify });
      }
      case "confirmTheme": {
        const found = await prisma.theme.findFirst({ where: { id: S("themeId"), organisationId: org.id } });
        if (!found) return NextResponse.json({ error: t("Unknown theme.") }, { status: 404 });
        const theme = await prisma.theme.update({ where: { id: found.id }, data: { status: "confirmed" } });
        await logActivity({ actor: user, category: "Focus Groups", action: `Confirmed theme "${theme.name}"`, entityType: "Theme", entityId: theme.id });
        await logAiAction({ actor: user, step: "Focus-group synthesis", action: "Accept", detail: `confirmed theme "${theme.name}"`, entityType: "Theme", entityId: theme.id });
        return NextResponse.json({ ok: true });
      }
      case "deleteTheme": {
        await prisma.theme.deleteMany({ where: { id: S("themeId"), organisationId: org.id } });
        return NextResponse.json({ ok: true });
      }
      default:
        return NextResponse.json({ error: t("Unknown action") }, { status: 400 });
    }
  });
}

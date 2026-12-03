import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db/prisma";
import { requireApiUser, handle } from "@/lib/api";
import { assertFullPlan } from "@/lib/plan";
import { assertCan, ForbiddenError, resolveEmployeeContext } from "@/lib/auth/scope";
import { permission } from "@/lib/auth/rbac";
import { getActiveOrg } from "@/lib/org";
import { generateDraftCalendar, validateWindow, DEFAULT_FACILITATOR, EXTERNAL_FACILITATOR } from "@/lib/analysis/calendar";
import { computeRoadmap, loadRoadmapPlan, parseDay, isoDay } from "@/lib/analysis/roadmap";
import { logActivity } from "@/lib/activity";
import { notify } from "@/lib/notify";
import { ROLE_META } from "@/lib/constants";
import type { SessionUser } from "@/lib/auth/session";
import { getT } from "@/lib/i18n/server";
import { tx } from "@/lib/i18n/config";

// Training calendar (BRD v2.1 §6.11): Draft → Constraints → Lock.
// generate      — re-flow the draft from the approved & locked roadmap
// constraints   — confirm the constraints step (inherited from the roadmap)
// modifyEvent   — reschedule (inside the roadmap quarter, outside blackouts), cohort size ≥ 1, facilitator, location
// statusEvent   — Scheduled → Suspended | Cancelled; Suspended → Scheduled | Cancelled; Cancelled → Scheduled
// lock / unlock — HR Head; unlock needs a reason, returns to Draft; the next lock is a new version
// lmsPreview / lmsSync — locked calendars only; Scheduled sessions only
const LMS_TARGETS = ["Cornerstone", "SAP SuccessFactors", "Workday Learning", "Moodle", "Docebo", "Other configured connector"] as const;
const LOCK_MSG = "Approve & lock the calendar before pushing to the LMS";
const STATUS_LOCKED_MSG = tx("Unlock the calendar to change its status");
const TRANSITIONS: Record<string, string[]> = { Scheduled: ["Suspended", "Cancelled"], Suspended: ["Scheduled", "Cancelled"], Cancelled: ["Scheduled"] };

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, tx("Use a valid date."));
const schema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("generate") }),
  z.object({ action: z.literal("constraints") }),
  z.object({
    action: z.literal("modifyEvent"), eventId: z.string().min(1),
    start: day.optional(), end: day.optional(),
    headcount: z.coerce.number().int(tx("Cohort size must be a whole number.")).min(1, tx("Cohort size must be at least 1.")).optional(),
    facilitator: z.string().trim().max(120).optional(), location: z.string().trim().max(120).optional(),
  }),
  z.object({ action: z.literal("statusEvent"), eventId: z.string().min(1), status: z.enum(["Scheduled", "Suspended", "Cancelled"]) }),
  z.object({ action: z.literal("lock") }),
  z.object({ action: z.literal("unlock"), reason: z.string().trim().min(1, tx("A reason is required to unlock the calendar.")).max(1000) }),
  z.object({ action: z.literal("lmsPreview"), target: z.enum(LMS_TARGETS), connector: z.string().trim().max(80).optional() }),
  z.object({ action: z.literal("lmsSync"), target: z.enum(LMS_TARGETS), connector: z.string().trim().max(80).optional() }),
]);

const err = (message: string, status = 409) => NextResponse.json({ error: message }, { status });
const bumpVersion = (v: string) => `v${(parseInt(v.replace(/^v/, ""), 10) || 1) + 1}.0`;

/** Department Heads (E/D) may only modify sessions for their own department. */
async function assertSessionScope(user: SessionUser, department: string | null) {
  if (permission(user.role, "calendar.modify").scope !== "D") return;
  const ctx = await resolveEmployeeContext(user);
  const depts = (department ?? "").split(" + ");
  if (!ctx.department || !depts.includes(ctx.department)) throw new ForbiddenError(tx("You can only change sessions for your own department."));
}

/** Facilitator (if a user), cohort participants (users in the cohort's departments) and Programme Admins. */
async function sessionRecipients(organisationId: string, ev: { facilitator: string | null; department: string | null }): Promise<string[]> {
  const ids = new Set<string>();
  if (ev.facilitator && ev.facilitator !== DEFAULT_FACILITATOR && ev.facilitator !== EXTERNAL_FACILITATOR) {
    const f = await prisma.user.findFirst({ where: { name: ev.facilitator, active: true }, select: { id: true } });
    if (f) ids.add(f.id);
  }
  const depts = (ev.department ?? "").split(" + ").filter(Boolean);
  if (depts.length) {
    const users = await prisma.user.findMany({ where: { active: true, employee: { organisationId, department: { in: depts }, active: true } }, select: { id: true } });
    users.forEach((u) => ids.add(u.id));
  }
  return [...ids];
}

export async function POST(req: Request) {
  const t = await getT();
  return handle(async () => {
    const user = await requireApiUser();
    await assertFullPlan(); // Free trial stops after Consolidation
    const org = await getActiveOrg();
    if (!org) return err(t("No cycle."), 400);
    const parsed = schema.safeParse(await req.json().catch(() => ({})));
    if (!parsed.success) return err(t(parsed.error.issues[0]?.message || "Invalid request."), 400);
    const body = parsed.data;
    const plan = await prisma.calendarPlan.findUnique({ where: { organisationId: org.id } });
    const locked = plan?.status === "locked";

    switch (body.action) {
      case "generate": {
        assertCan(user, "calendar.modify", "A");
        if (locked) return err(t("The calendar is locked. Unlock it to make changes."));
        const rm = await loadRoadmapPlan(org.id);
        if (rm.status !== "locked") return err(t("The roadmap must be approved & locked before the calendar can be generated from it."));
        const n = await generateDraftCalendar(org.id);
        await logActivity({ actor: user, category: "Calendar", action: `Re-generated the draft calendar from the locked roadmap (${n} sessions)`, entityType: "CalendarPlan", entityId: org.id });
        return NextResponse.json({ ok: true, sessions: n });
      }
      case "constraints": {
        assertCan(user, "calendar.modify", "A");
        if (!plan) return err(t("No calendar yet."));
        if (locked) return err(t("The calendar is locked. Unlock it to make changes."));
        await prisma.calendarPlan.update({ where: { organisationId: org.id }, data: { constraintsDone: true } });
        await logActivity({ actor: user, category: "Calendar", action: "Confirmed the calendar constraints", entityType: "CalendarPlan", entityId: org.id });
        return NextResponse.json({ ok: true });
      }
      case "modifyEvent": {
        assertCan(user, "calendar.modify", "E");
        if (!plan) return err(t("No calendar yet."));
        if (locked) return err(t("The calendar is locked. Unlock it to make changes."));
        const ev = await prisma.calendarEvent.findFirst({ where: { id: body.eventId, calendarPlanId: plan.id } });
        if (!ev) return err(t("Session not found."), 404);
        await assertSessionScope(user, ev.department);
        const start = body.start ?? isoDay(ev.startDate), end = body.end ?? isoDay(ev.endDate);
        if (body.start || body.end) {
          const rm = await computeRoadmap(org.id);
          const q = ev.quarter ? rm.quarters.find((x) => x.key === ev.quarter) : undefined;
          const blackouts = rm.blackouts.length ? rm.blackouts : (plan.blackoutsJson ? JSON.parse(plan.blackoutsJson) : []);
          const v = validateWindow(start, end, q, blackouts, t);
          if (v) return err(v, 400);
        }
        const data = {
          startDate: parseDay(start), endDate: parseDay(end),
          ...(body.headcount != null ? { headcount: body.headcount } : {}),
          ...(body.facilitator !== undefined ? { facilitator: body.facilitator || DEFAULT_FACILITATOR } : {}),
          ...(body.location !== undefined ? { location: body.location || "Site TBC" } : {}),
        };
        const before = { start: isoDay(ev.startDate), end: isoDay(ev.endDate), headcount: ev.headcount, facilitator: ev.facilitator, location: ev.location };
        await prisma.calendarEvent.update({ where: { id: ev.id }, data });
        const after = { start, end, headcount: data.headcount ?? ev.headcount, facilitator: data.facilitator ?? ev.facilitator, location: data.location ?? ev.location };
        await logActivity({ actor: user, category: "Calendar", action: `Modified session "${ev.name}" (${ev.cohort ?? "cohort"})`, entityType: "CalendarEvent", entityId: ev.id, before, after });
        return NextResponse.json({ ok: true });
      }
      case "statusEvent": {
        assertCan(user, "calendar.modify", "E");
        if (!plan) return err(t("No calendar yet."));
        if (locked) return err(t(STATUS_LOCKED_MSG));
        const ev = await prisma.calendarEvent.findFirst({ where: { id: body.eventId, calendarPlanId: plan.id } });
        if (!ev) return err(t("Session not found."), 404);
        await assertSessionScope(user, ev.department);
        if (!(TRANSITIONS[ev.status] ?? []).includes(body.status)) return err(t("A {status} session cannot move to {status2}.", { status: ev.status, status2: body.status }), 400);
        await prisma.calendarEvent.update({ where: { id: ev.id }, data: { status: body.status } });
        const verb = body.status === "Scheduled" ? "Reinstated" : body.status;
        await logActivity({ actor: user, category: "Calendar", action: `${verb} session "${ev.name}" (${ev.cohort ?? "cohort"}, ${ev.headcount} participants)`, entityType: "CalendarEvent", entityId: ev.id, before: { status: ev.status }, after: { status: body.status } });
        const recipientIds = await sessionRecipients(org.id, ev);
        await notify({
          event: "calendar.session.status", title: `Session ${verb.toLowerCase()}: ${ev.name}`,
          body: `${ev.name} (${ev.cohort ?? "cohort"}, ${isoDay(ev.startDate)} to ${isoDay(ev.endDate)}) is now ${body.status}.`,
          recipientIds, recipientRoles: ["PROGRAM_ADMIN"], link: "calendar", payload: { eventId: ev.id, from: ev.status, to: body.status },
        });
        return NextResponse.json({ ok: true });
      }
      case "lock": {
        assertCan(user, "calendar.lock", "A"); // HR Head
        if (!plan) return err(t("Generate the calendar first."));
        if (!plan.constraintsDone) return err(t("Complete the constraints step before locking the calendar."));
        if (locked) return err(t("Already locked."));
        // An unlock since the previous lock (unlockReason set) makes this lock a new version.
        const version = plan.unlockReason ? bumpVersion(plan.version) : plan.version;
        await prisma.calendarPlan.update({ where: { organisationId: org.id }, data: { status: "locked", version, unlockReason: null, lockedByName: `${user.name} · ${ROLE_META[user.role].label}`, lockedAt: new Date() } });
        await logActivity({ actor: user, category: "Calendar", action: `Approved & locked the training calendar (${version})`, entityType: "CalendarPlan", entityId: org.id, before: { status: "draft", version: plan.version }, after: { status: "locked", version } });
        await notify({ event: "calendar.locked", title: tx("Training calendar approved and locked"), body: `Version ${version}.`, recipientRoles: ["PROGRAM_ADMIN", "DEPT_HEAD", "HR_HEAD"], link: "calendar" });
        return NextResponse.json({ ok: true });
      }
      case "unlock": {
        assertCan(user, "calendar.lock", "A");
        if (!plan || !locked) return err(t("The calendar is not locked."));
        await prisma.calendarPlan.update({ where: { organisationId: org.id }, data: { status: "draft", unlockReason: body.reason, lockedByName: null, lockedAt: null } });
        await logActivity({ actor: user, category: "Calendar", action: `Unlocked the training calendar (${plan.version}) — returned to Draft`, entityType: "CalendarPlan", entityId: org.id, before: { status: "locked" }, after: { status: "draft" }, reason: body.reason });
        await notify({ event: "calendar.unlocked", title: tx("Training calendar re-opened"), body: `${user.name} unlocked the calendar: ${body.reason}`, recipientRoles: ["PROGRAM_ADMIN", "DEPT_HEAD"], link: "calendar" });
        return NextResponse.json({ ok: true });
      }
      case "lmsPreview":
      case "lmsSync": {
        assertCan(user, "calendar.modify", "A");
        if (!plan || !locked) return err(LOCK_MSG);
        const system = body.target === "Other configured connector" ? (body.connector || t("the configured connector")) : body.target;
        const events = await prisma.calendarEvent.findMany({ where: { calendarPlanId: plan.id, status: "Scheduled" }, select: { headcount: true } });
        const sessions = events.length, enrolments = events.reduce((a, e) => a + e.headcount, 0);
        const preview = `${sessions} sessions · ${enrolments} enrolments will be created`;
        if (body.action === "lmsPreview") return NextResponse.json({ ok: true, sessions, enrolments, preview, system });
        await prisma.calendarPlan.update({ where: { organisationId: org.id }, data: { lmsTarget: system, lmsSyncedAt: new Date() } });
        await logActivity({ actor: user, category: "Calendar", action: `Pushed the locked calendar (${plan.version}) to ${system}: ${sessions} sessions, ${enrolments} enrolments`, entityType: "CalendarPlan", entityId: org.id, after: { target: system, sessions, enrolments } });
        return NextResponse.json({ ok: true, sessions, enrolments, message: t("{sessions} sessions and {enrolments} enrolments pushed to {system}.", { sessions, enrolments, system }) });
      }
    }
  });
}

// Survey reminders (BRD §6.4, v2.1 decision 11): every `Survey.reminderEveryDays` (default 3) to
// non-completers and their manager, plus an on-demand reminder from the Programme Admin. There is
// no scheduler in this build, so the scheduled pass runs lazily: whenever the survey configure /
// tracking views are read, a pass is due once lastReminderAt (or the open date) + N days ≤ now.
import "server-only";
import type { Survey } from "@prisma/client";
import { prisma } from "@/lib/db/prisma";
import { notify } from "@/lib/notify";
import { logActivity } from "@/lib/activity";
import type { SessionUser } from "@/lib/auth/session";
import { DAY_MS, inScopeEmployees, userIdsForEmployees, windowState } from "@/lib/survey/cycle";
import { tx } from "@/lib/i18n/config";

export interface ReminderResult { sent: boolean; employees: number; managers: number; reason?: string }

/** Run the scheduled reminder pass if one is due. Safe to call on every read. */
export async function maybeRunScheduledReminders(s: Survey): Promise<ReminderResult | null> {
  if (!windowState(s).open) return null;
  const every = Math.max(1, s.reminderEveryDays || 3);
  const last = s.lastReminderAt ?? s.opensAt;
  if (!last || last.getTime() + every * DAY_MS > Date.now()) return null;
  // Claim the pass atomically so concurrent readers don't double-send.
  const claimed = await prisma.survey.updateMany({ where: { id: s.id, lastReminderAt: s.lastReminderAt }, data: { lastReminderAt: new Date() } });
  if (claimed.count !== 1) return null;
  return sendReminders(s, null, "scheduled");
}

/** On-demand reminder (Programme Admin). */
export async function sendReminderNow(s: Survey, actor: SessionUser): Promise<ReminderResult> {
  const w = windowState(s);
  if (!w.open) return { sent: false, employees: 0, managers: 0, reason: w.reason ?? tx("The survey is not open.") };
  await prisma.survey.update({ where: { id: s.id }, data: { lastReminderAt: new Date() } });
  return sendReminders(s, actor, "on-demand");
}

async function sendReminders(s: Survey, actor: SessionUser | null, kind: "scheduled" | "on-demand"): Promise<ReminderResult> {
  const emps = await inScopeEmployees(s.organisationId);
  const responses = await prisma.surveyResponse.findMany({ where: { surveyId: s.id, status: "submitted" }, select: { employeeId: true, raterType: true } });
  const selfDone = new Set(responses.filter((r) => r.raterType === "self").map((r) => r.employeeId));
  const mgrDone = new Set(responses.filter((r) => r.raterType === "manager").map((r) => r.employeeId));

  // Non-completers: employees without a submitted self-assessment; managers with outstanding ratings.
  const selfPending = s.selfEnabled ? emps.filter((e) => !selfDone.has(e.id)) : [];
  const mgrPendingFor = new Map<string, { own: number; team: number }>(); // managerId → counts
  for (const e of emps) {
    if (!e.managerId) continue;
    const own = s.managerEnabled && !mgrDone.has(e.id) ? 1 : 0;
    const team = s.selfEnabled && !selfDone.has(e.id) ? 1 : 0;
    if (!own && !team) continue;
    const c = mgrPendingFor.get(e.managerId) || { own: 0, team: 0 };
    c.own += own; c.team += team;
    mgrPendingFor.set(e.managerId, c);
  }

  const users = await userIdsForEmployees([...selfPending.map((e) => e.id), ...mgrPendingFor.keys()]);
  const closes = s.closesAt ? ` The window closes on ${s.closesAt.toLocaleDateString("en-GB", { day: "numeric", month: "short" })}.` : "";
  const empIds = selfPending.map((e) => users.get(e.id)).filter((x): x is string => !!x);
  if (empIds.length) {
    await notify({ event: "survey.reminder.self", title: tx("Reminder: your self-assessment is waiting"), body: `Please complete your self-assessment.${closes}`, recipientIds: empIds, link: "me_survey" });
  }
  let mgrCount = 0;
  for (const [managerId, c] of mgrPendingFor) {
    const uid = users.get(managerId);
    if (!uid) continue;
    const parts = [c.own ? `${c.own} rating${c.own === 1 ? "" : "s"} still to submit` : "", c.team ? `${c.team} report${c.team === 1 ? "" : "s"} yet to self-assess` : ""].filter(Boolean);
    await notify({ event: "survey.reminder.manager", title: tx("Reminder: team assessments outstanding"), body: `You have ${parts.join(" and ")}.${closes}`, recipientIds: [uid], link: "mgr_assess" });
    mgrCount++;
  }
  await logActivity({
    actor, category: "Survey",
    action: `Sent ${kind} survey reminder to ${empIds.length} non-completer${empIds.length === 1 ? "" : "s"} and ${mgrCount} manager${mgrCount === 1 ? "" : "s"}`,
    entityType: "Survey", entityId: s.id,
  });
  return { sent: true, employees: empIds.length, managers: mgrCount };
}

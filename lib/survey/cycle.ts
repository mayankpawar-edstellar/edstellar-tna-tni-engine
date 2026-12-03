// Survey window, scope and status helpers (BRD §6.4, v2.1). One place decides who is in scope for
// the survey, whether the window is open, and auto-closes a live survey once its close date has
// passed (closure is applied lazily, on read — there is no cron in this build).
import "server-only";
import type { Survey } from "@prisma/client";
import { prisma } from "@/lib/db/prisma";
import { logActivity } from "@/lib/activity";
import { tx } from "@/lib/i18n/config";

export const DAY_MS = 86_400_000;
/** Default survey window: close = open + 21 days (three weeks). */
export const DEFAULT_WINDOW_DAYS = 21;
export const DEFAULT_REMINDER_DAYS = 3;

/** The org's current survey (latest), with the auto-close applied. */
export async function currentSurvey(organisationId: string): Promise<Survey | null> {
  const s = await prisma.survey.findFirst({ where: { organisationId }, orderBy: { createdAt: "desc" } });
  return s ? syncSurveyStatus(s) : null;
}

/** A live survey whose close date has passed is closed (logged once). Returns the fresh row. */
export async function syncSurveyStatus(s: Survey): Promise<Survey> {
  if (s.status !== "live" || !s.closesAt || s.closesAt.getTime() > Date.now()) return s;
  // Conditional update so concurrent readers close it (and log it) only once.
  const res = await prisma.survey.updateMany({ where: { id: s.id, status: "live" }, data: { status: "closed" } });
  if (res.count === 1) {
    await logActivity({ actor: null, category: "Survey", action: `Survey window closed automatically (close date ${s.closesAt.toISOString().slice(0, 10)} passed)`, entityType: "Survey", entityId: s.id, before: { status: "live" }, after: { status: "closed" } });
  }
  return { ...s, status: "closed" };
}

/** Whether responses can be saved / submitted / updated right now. */
export function windowState(s: Pick<Survey, "status" | "opensAt" | "closesAt">): { open: boolean; reason: string | null } {
  const now = Date.now();
  if (s.status === "closed" || (s.closesAt && s.closesAt.getTime() <= now)) return { open: false, reason: tx("The survey window has closed — responses can no longer be submitted or updated.") };
  if (s.status !== "live") return { open: false, reason: tx("The survey is not live.") };
  if (s.opensAt && s.opensAt.getTime() > now) return { open: false, reason: `The survey window opens on ${fmtDate(s.opensAt)}.` };
  return { open: true, reason: null };
}

/** Whole days until the window closes (0 on the last day, null without a close date). */
export function daysRemaining(closesAt: Date | null): number | null {
  if (!closesAt) return null;
  return Math.max(0, Math.ceil((closesAt.getTime() - Date.now()) / DAY_MS));
}

export function fmtDate(d: Date): string {
  return d.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric" });
}

/**
 * In-scope employees: active, consented, not excluded from assessment (decision 9) and holding a
 * role. Everyone here is invited; their reporting managers rate them.
 */
export async function inScopeEmployees(organisationId: string) {
  return prisma.employee.findMany({
    where: { organisationId, active: true, consent: true, excludedFromAssessment: false, jobRole: { not: null } },
    select: { id: true, fullName: true, department: true, managerId: true },
  });
}

/** User ids linked to the given employee ids (active logins only). */
export async function userIdsForEmployees(employeeIds: string[]): Promise<Map<string, string>> {
  if (employeeIds.length === 0) return new Map();
  const users = await prisma.user.findMany({
    where: { employeeId: { in: employeeIds }, active: true, status: { not: "Deactivated" } },
    select: { id: true, employeeId: true },
  });
  return new Map(users.filter((u) => u.employeeId).map((u) => [u.employeeId!, u.id]));
}

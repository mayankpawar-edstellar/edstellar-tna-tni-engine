import { NextResponse } from "next/server";
import { prisma } from "@/lib/db/prisma";
import { requireApiUser, handle } from "@/lib/api";
import { assertCan } from "@/lib/auth/scope";
import { getActiveOrg } from "@/lib/org";
import { currentSurvey, inScopeEmployees, daysRemaining } from "@/lib/survey/cycle";
import { maybeRunScheduledReminders } from "@/lib/jobs/reminders";

// Completion dashboard (BRD §6.4, v2.1): self + manager completion %, invites sent, days to close,
// and completion by department (the client sorts lowest first for the selected source).
// Reading it also applies the auto-close and runs a scheduled reminder pass when one is due.
export async function GET() {
  return handle(async () => {
    const user = await requireApiUser();
    assertCan(user, "surveyAnalysis.view", "V");
    const org = await getActiveOrg();
    if (!org) return NextResponse.json({ byDept: [], totals: null });
    const survey = await currentSurvey(org.id);
    if (!survey || survey.status === "draft") return NextResponse.json({ byDept: [], totals: null });
    await maybeRunScheduledReminders(survey);
    const fresh = await prisma.survey.findUnique({ where: { id: survey.id }, select: { lastReminderAt: true } });

    const employees = await inScopeEmployees(org.id);
    const responses = await prisma.surveyResponse.findMany({ where: { surveyId: survey.id, employeeId: { in: employees.map((e) => e.id) } }, select: { employeeId: true, raterType: true, status: true } });

    const submittedSelf = new Set(responses.filter((r) => r.raterType === "self" && r.status === "submitted").map((r) => r.employeeId));
    const submittedMgr = new Set(responses.filter((r) => r.raterType === "manager" && r.status === "submitted").map((r) => r.employeeId));

    const byDeptMap = new Map<string, { dept: string; n: number; self: number; mgr: number; mgrEligible: number }>();
    for (const e of employees) {
      const key = e.department || "—";
      const row = byDeptMap.get(key) || { dept: key, n: 0, self: 0, mgr: 0, mgrEligible: 0 };
      row.n++;
      if (submittedSelf.has(e.id)) row.self++;
      if (e.managerId) { row.mgrEligible++; if (submittedMgr.has(e.id)) row.mgr++; }
      byDeptMap.set(key, row);
    }
    const byDept = [...byDeptMap.values()].map((r) => ({
      d: r.dept, n: r.n,
      self: r.n ? Math.round((r.self / r.n) * 100) : 0,
      mgr: r.mgrEligible ? Math.round((r.mgr / r.mgrEligible) * 100) : 0,
    }));

    const totalN = employees.length;
    const withMgr = employees.filter((e) => e.managerId);
    const managers = new Set(withMgr.map((e) => e.managerId)).size;
    const submittedMgrInScope = withMgr.filter((e) => submittedMgr.has(e.id)).length;
    const totals = {
      selfPct: totalN ? Math.round((submittedSelf.size / totalN) * 100) : 0,
      mgrPct: withMgr.length ? Math.round((submittedMgrInScope / withMgr.length) * 100) : 0,
      selfEnabled: survey.selfEnabled,
      managerEnabled: survey.managerEnabled,
      invited: totalN,
      managers,
      invitesSent: (survey.selfEnabled ? totalN : 0) + (survey.managerEnabled ? managers : 0),
      daysToClose: daysRemaining(survey.closesAt),
      closesAt: survey.closesAt?.toISOString() ?? null,
      reminderEveryDays: survey.reminderEveryDays,
      lastReminderAt: fresh?.lastReminderAt?.toISOString() ?? null,
      status: survey.status,
    };
    return NextResponse.json({ byDept, totals });
  });
}

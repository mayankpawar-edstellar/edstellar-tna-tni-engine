import { NextResponse } from "next/server";
import { prisma } from "@/lib/db/prisma";
import { requireApiUser, handle } from "@/lib/api";
import { assertCan } from "@/lib/auth/scope";
import { getActiveOrg } from "@/lib/org";
import { logActivity } from "@/lib/activity";
import { notify } from "@/lib/notify";
import { currentSurvey, inScopeEmployees, userIdsForEmployees, daysRemaining } from "@/lib/survey/cycle";
import { getT } from "@/lib/i18n/server";
import { tx } from "@/lib/i18n/config";

// AI calls / bulk work can run for minutes; serverless hosts (Vercel) cut functions off at this limit.
export const maxDuration = 300;

// Deploy the survey: status → live, and invite every in-scope employee and their managers by user
// (BRD §6.4 / §9.1, v2.1). Programme Admin only, only once the HR Head has locked the instrument,
// and never without a survey window (open + close dates).
export async function POST() {
  const t = await getT();
  return handle(async () => {
    const user = await requireApiUser();
    assertCan(user, "survey.configure", "F");
    const org = await getActiveOrg();
    if (!org) return NextResponse.json({ error: t("Complete setup first.") }, { status: 400 });

    const survey = await currentSurvey(org.id);
    if (!survey) return NextResponse.json({ error: t("Configure the survey first.") }, { status: 409 });
    if (survey.status === "live") return NextResponse.json({ error: t("The survey is already live.") }, { status: 409 });
    if (survey.status === "closed") return NextResponse.json({ error: t("The survey window has closed.") }, { status: 409 });
    // Separation of duties (prototype v2.0): deploy only after the HR Head validated & locked it.
    if (!survey.generatedAt) return NextResponse.json({ error: t("Generate the survey questions first.") }, { status: 409 });
    if (!survey.instrumentLocked) return NextResponse.json({ error: t("The HR Head must validate and lock the instrument before it can be deployed.") }, { status: 409 });
    if (!survey.opensAt || !survey.closesAt) return NextResponse.json({ error: t("Set the survey window (open and close dates) before deploying.") }, { status: 409 });
    if (survey.closesAt.getTime() <= Date.now()) return NextResponse.json({ error: t("The close date has already passed — set a new survey window before deploying.") }, { status: 409 });

    const emps = await inScopeEmployees(org.id);
    if (emps.length === 0) return NextResponse.json({ error: t("No in-scope employees to survey. Import employees first.") }, { status: 409 });

    await prisma.survey.update({ where: { id: survey.id }, data: { status: "live" } });

    // Invites go to people, not role broadcasts: each in-scope employee, and each of their managers.
    const managerIds = [...new Set(emps.map((e) => e.managerId).filter((x): x is string => !!x))];
    const users = await userIdsForEmployees([...emps.map((e) => e.id), ...managerIds]);
    const closes = survey.closesAt.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
    const selfIds = survey.selfEnabled ? emps.map((e) => users.get(e.id)).filter((x): x is string => !!x) : [];
    const mgrIds = survey.managerEnabled ? managerIds.map((m) => users.get(m)).filter((x): x is string => !!x) : [];
    if (selfIds.length) await notify({ event: "survey.invite.self", title: tx("Your self-assessment is ready"), recipientIds: selfIds, body: `Rate your proficiency for your role. The window closes on ${closes}.`, link: "me_survey" });
    if (mgrIds.length) await notify({ event: "survey.invite.manager", title: tx("Team assessments are open"), recipientIds: mgrIds, body: `Rate each of your direct reports. The window closes on ${closes}.`, link: "mgr_assess" });
    await logActivity({
      actor: user, category: "Survey",
      action: `Deployed survey to ${emps.length} employees and their ${managerIds.length} managers (${selfIds.length + mgrIds.length} invites sent; closes ${closes})`,
      entityType: "Survey", entityId: survey.id, before: { status: survey.status }, after: { status: "live" },
    });

    return NextResponse.json({ ok: true, invited: emps.length, managers: managerIds.length, invitesSent: selfIds.length + mgrIds.length, daysRemaining: daysRemaining(survey.closesAt) });
  });
}

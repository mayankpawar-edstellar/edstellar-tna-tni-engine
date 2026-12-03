import { prisma } from "@/lib/db/prisma";
import { requireUser } from "@/lib/auth/session";
import { getActiveOrg } from "@/lib/org";
import { getRoleInstrument, skillAnswers, compAnswers, subjectMeta } from "@/lib/survey/instrument";
import { currentSurvey, windowState, daysRemaining } from "@/lib/survey/cycle";
import { PageHeader } from "@/components/PageHeader";
import { RatingForm, type RatingInitial } from "@/components/survey/RatingForm";
import { getT } from "@/lib/i18n/server";

export async function EmployeeSurveyView() {
  const user = await requireUser();
  const org = await getActiveOrg();
  const t = await getT();

  if (!user.employeeId) {
    return <><PageHeader title={t("My assessment")} subtitle={t("Complete your self-assessment.")} /><div className="emptybox"><div style={{ fontWeight: 600, color: "var(--ink)" }}>{t("No employee record linked")}</div><div>{t("Your login isn't linked to an employee record yet. Ask the Programme Admin to link your account.")}</div></div></>;
  }
  const employee = await prisma.employee.findUnique({ where: { id: user.employeeId } });
  if (!org || !employee) return <div className="emptybox">{t("No cycle.")}</div>;

  const latest = await currentSurvey(org.id);
  const survey = latest && latest.status !== "draft" ? latest : null;
  if (!survey) {
    return <><PageHeader title={t("My assessment")} subtitle={t("Complete your self-assessment.")} /><div className="emptybox"><div style={{ fontWeight: 600, color: "var(--ink)" }}>{t("The survey isn't open yet")}</div><div>{t("You'll be notified when the assessment window opens.")}</div></div></>;
  }

  const inst = await getRoleInstrument(org.id, employee.jobRole, { qPerSkill: survey.qPerSkill, qPerComp: survey.qPerComp });
  if (!survey.selfEnabled) {
    return <><PageHeader title={t("My assessment")} subtitle={t("Complete your self-assessment.")} /><div className="emptybox"><div style={{ fontWeight: 600, color: "var(--ink)" }}>{t("No self-assessment this cycle")}</div><div>{t("This cycle's survey collects manager ratings only.")}</div></div></>;
  }
  if (inst.skills.length === 0 && inst.competencies.length === 0) {
    return <><PageHeader title={t("My assessment")} subtitle={t("Complete your self-assessment.")} /><div className="emptybox"><div style={{ fontWeight: 600, color: "var(--ink)" }}>{t("No items for your role")}</div><div>{t("Your role “{role}” has no mapped skills in the framework yet.", { role: employee.jobRole })}</div></div></>;
  }

  const existing = await prisma.surveyResponse.findUnique({
    where: { surveyId_employeeId_raterType: { surveyId: survey.id, employeeId: employee.id, raterType: "self" } },
    include: { ratings: true },
  });
  const initial: RatingInitial = {
    skillLevels: Object.fromEntries((existing?.ratings || []).filter((r) => r.itemType === "skill").map((r) => [r.itemKey, r.level])),
    skillAnswers: skillAnswers(existing?.ratings || []),
    compLevels: Object.fromEntries((existing?.ratings || []).filter((r) => r.itemType === "competency").map((r) => [r.itemKey, r.level])),
    compAnswers: compAnswers(existing?.ratings || []),
    devRequest: await prisma.devRequest.findFirst({ where: { surveyId: survey.id, employeeId: employee.id }, orderBy: { createdAt: "desc" } })
      .then((r) => (r ? { what: r.what, why: r.why ?? "", format: r.format ?? "" } : null)),
    submitted: existing?.status === "submitted",
  };
  const w = windowState(survey);
  const days = daysRemaining(survey.closesAt);

  return (
    <>
      <PageHeader title={t("My assessment")} subtitle={t("Rate your own skills and competencies for your role, then tell us what you'd like to develop. Your manager reviews it; nothing is shared beyond your line.")} />
      <RatingForm
        instrument={{ qPerSkill: inst.qPerSkill, skills: inst.skills.map((s) => ({ skillId: s.skillId, name: s.name })), competencies: inst.competencies.map((c) => ({ competencyId: c.competencyId, name: c.name, statements: c.statements })) }}
        employeeId={employee.id} raterType="self"
        subjectName={employee.fullName}
        subjectMeta={await subjectMeta(employee.id) + (w.open && days != null ? " · " + (days === 1 ? t("closes in 1 day") : t("closes in {n} days", { n: days })) : "")}
        initial={initial} showDevRequests window={{ open: w.open, reason: w.reason ? t(w.reason) : w.reason }}
      />
    </>
  );
}

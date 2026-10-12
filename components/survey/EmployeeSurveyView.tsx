import { prisma } from "@/lib/db/prisma";
import { requireUser } from "@/lib/auth/session";
import { getActiveOrg } from "@/lib/org";
import { getRoleInstrument, skillAnswers } from "@/lib/survey/instrument";
import { PageHeader } from "@/components/PageHeader";
import { RatingForm, type RatingInitial } from "@/components/survey/RatingForm";

export async function EmployeeSurveyView() {
  const user = await requireUser();
  const org = await getActiveOrg();

  if (!user.employeeId) {
    return <><PageHeader title="My assessment" subtitle="Complete your self-assessment." /><div className="emptybox"><div style={{ fontWeight: 600, color: "var(--ink)" }}>No employee record linked</div><div>Your login isn&apos;t linked to an employee record yet. Ask the Programme Admin to link your account.</div></div></>;
  }
  const employee = await prisma.employee.findUnique({ where: { id: user.employeeId } });
  if (!org || !employee) return <div className="emptybox">No cycle.</div>;

  const survey = await prisma.survey.findFirst({ where: { organisationId: org.id, status: "live" }, orderBy: { createdAt: "desc" } });
  if (!survey) {
    return <><PageHeader title="My assessment" subtitle="Complete your self-assessment." /><div className="emptybox"><div style={{ fontWeight: 600, color: "var(--ink)" }}>The survey isn&apos;t open yet</div><div>You&apos;ll be notified when the assessment window opens.</div></div></>;
  }

  const inst = await getRoleInstrument(org.id, employee.jobRole, { qPerSkill: survey.qPerSkill, qPerComp: survey.qPerComp });
  if (inst.skills.length === 0 && inst.competencies.length === 0) {
    return <><PageHeader title="My assessment" subtitle="Complete your self-assessment." /><div className="emptybox"><div style={{ fontWeight: 600, color: "var(--ink)" }}>No items for your role</div><div>Your role “{employee.jobRole}” has no mapped skills in the framework yet.</div></div></>;
  }

  const existing = await prisma.surveyResponse.findUnique({
    where: { surveyId_employeeId_raterType: { surveyId: survey.id, employeeId: employee.id, raterType: "self" } },
    include: { ratings: true },
  });
  const initial: RatingInitial = {
    skillLevels: Object.fromEntries((existing?.ratings || []).filter((r) => r.itemType === "skill").map((r) => [r.itemKey, r.level])),
    skillAnswers: skillAnswers(existing?.ratings || []),
    compLevels: Object.fromEntries((existing?.ratings || []).filter((r) => r.itemType === "competency").map((r) => [r.itemKey, r.level])),
    submitted: existing?.status === "submitted",
  };

  return (
    <>
      <PageHeader title="My assessment" subtitle="Rate your own skills and competencies for your role, then tell us what you'd like to develop. Your manager reviews it; nothing is shared beyond your line." />
      <RatingForm
        instrument={{ qPerSkill: inst.qPerSkill, skills: inst.skills.map((s) => ({ skillId: s.skillId, name: s.name })), competencies: inst.competencies.map((c) => ({ competencyId: c.competencyId, name: c.name, statements: c.statements })) }}
        employeeId={employee.id} raterType="self"
        subjectName={employee.fullName}
        subjectMeta={`${employee.jobRole} · ${employee.department} · ${employee.jobLevel}`}
        initial={initial} showDevRequests
      />
    </>
  );
}

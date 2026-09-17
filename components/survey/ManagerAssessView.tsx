import { prisma } from "@/lib/db/prisma";
import { requireUser } from "@/lib/auth/session";
import { getActiveOrg } from "@/lib/org";
import { employeeScopeWhere } from "@/lib/auth/scope";
import { PageHeader } from "@/components/PageHeader";
import { ManagerAssessClient, type TeamRow } from "@/components/survey/ManagerAssessClient";

export async function ManagerAssessView() {
  const user = await requireUser();
  const org = await getActiveOrg();
  if (!org) return <div className="emptybox">No cycle.</div>;

  const scope = await employeeScopeWhere(user);
  const team = await prisma.employee.findMany({ where: { AND: [{ organisationId: org.id, active: true }, scope] }, orderBy: { fullName: "asc" } });
  const survey = await prisma.survey.findFirst({ where: { organisationId: org.id, status: "live" }, orderBy: { createdAt: "desc" } });

  const responses = survey ? await prisma.surveyResponse.findMany({ where: { surveyId: survey.id, employeeId: { in: team.map((e) => e.id) } } }) : [];
  const selfSub = new Set(responses.filter((r) => r.raterType === "self" && r.status === "submitted").map((r) => r.employeeId));
  const mgrSub = new Set(responses.filter((r) => r.raterType === "manager" && r.status === "submitted").map((r) => r.employeeId));

  const rows: TeamRow[] = team.map((e) => ({
    id: e.id, name: e.fullName, role: e.jobRole, meta: `${e.department} · ${e.jobLevel}`,
    selfSubmitted: selfSub.has(e.id), mgrSubmitted: mgrSub.has(e.id),
  }));

  return (
    <>
      <PageHeader title="Team assessments" subtitle="Rate each of your reports on the skills and competencies their role requires. Your ratings anchor their gap analysis; the self-vs-manager difference is the perception gap." />
      {!survey ? (
        <div className="emptybox"><div style={{ fontWeight: 600, color: "var(--ink)" }}>The survey isn&apos;t open yet</div></div>
      ) : rows.length === 0 ? (
        <div className="emptybox"><div style={{ fontWeight: 600, color: "var(--ink)" }}>No direct reports</div><div>No employees report to you in this cycle&apos;s data.</div></div>
      ) : (
        <ManagerAssessClient rows={rows} />
      )}
    </>
  );
}

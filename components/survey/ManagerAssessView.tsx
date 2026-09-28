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

  // Calibration feedback from the Department Head on this manager's reports (BRD §6.4b, v1.9).
  const cals = await prisma.ratingCalibration.findMany({ where: { organisationId: org.id, employeeId: { in: team.map((e) => e.id) } }, orderBy: { createdAt: "desc" } });
  const calibrated = cals.filter((c) => c.action === "calibrate");
  const sentBack = cals.filter((c) => c.action === "send_back");
  const dhName = cals[0]?.byName ?? "your department head";

  return (
    <>
      <PageHeader title="Team assessments" subtitle="Rate each of your reports on the skills and competencies their role requires. Your ratings anchor their gap analysis; the self-vs-manager difference is the perception gap." />
      {(calibrated.length > 0 || sentBack.length > 0) && (
        <div className="anchornote" style={{ borderColor: "var(--brass)", background: "var(--brass-050)" }}>
          <div>
            <b>Calibration from your department head.</b>{" "}
            {calibrated.map((c) => `On ${c.employeeName} · ${c.itemName}: adjusted ${c.originalLevel}→${c.calibratedLevel} — “${c.reason}”.`).join(" ")}{" "}
            {sentBack.map((c) => `On ${c.employeeName} · ${c.itemName}: sent back to revise — “${c.reason}”.`).join(" ")}{" "}
            Your original ratings are preserved — speak with {dhName} to discuss.
          </div>
        </div>
      )}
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

import { prisma } from "@/lib/db/prisma";
import { requireUser } from "@/lib/auth/session";
import { getActiveOrg } from "@/lib/org";
import { employeeScopeWhere } from "@/lib/auth/scope";
import { currentSurvey, windowState } from "@/lib/survey/cycle";
import { PageHeader } from "@/components/PageHeader";
import { ManagerAssessClient, type TeamRow } from "@/components/survey/ManagerAssessClient";
import { isFullAccess } from "@/lib/auth/rbac";
import { getT } from "@/lib/i18n/server";

// Team Assessments roster (BRD §6.4, v2.1): counts to rate / submitted / outstanding; per report the
// self status, the manager's own status (Not started / Submitted), Rate or Review, the report's
// development request, and the Department Head's calibrations and send-backs (originals preserved).
export async function ManagerAssessView() {
  const user = await requireUser();
  const org = await getActiveOrg();
  const t = await getT();
  if (!org) return <div className="emptybox">{t("No cycle.")}</div>;

  const scope = await employeeScopeWhere(user);
  const team = await prisma.employee.findMany({ where: { AND: [{ organisationId: org.id, active: true }, scope, ...(user.employeeId ? [{ id: { not: user.employeeId } }] : [])] }, orderBy: { fullName: "asc" } });
  const latest = await currentSurvey(org.id);
  const survey = latest && latest.status !== "draft" ? latest : null;
  const ids = team.map((e) => e.id);

  const responses = survey ? await prisma.surveyResponse.findMany({ where: { surveyId: survey.id, employeeId: { in: ids } } }) : [];
  const selfStatus = new Map(responses.filter((r) => r.raterType === "self").map((r) => [r.employeeId, r.status]));
  const mgrSub = new Set(responses.filter((r) => r.raterType === "manager" && r.status === "submitted").map((r) => r.employeeId));
  const devs = survey ? await prisma.devRequest.findMany({ where: { surveyId: survey.id, employeeId: { in: ids } }, orderBy: { createdAt: "desc" } }) : [];
  const devBy = new Map<string, (typeof devs)[number]>();
  devs.forEach((d) => { if (!devBy.has(d.employeeId)) devBy.set(d.employeeId, d); });

  // Calibration feedback from the Department Head on this manager's reports (BRD §6.4b).
  const cals = await prisma.ratingCalibration.findMany({ where: { organisationId: org.id, employeeId: { in: ids } }, orderBy: { createdAt: "desc" } });
  const calBy = new Map<string, { cal: number; sb: number }>();
  cals.forEach((c) => { const x = calBy.get(c.employeeId) || { cal: 0, sb: 0 }; if (c.action === "calibrate") x.cal++; else x.sb++; calBy.set(c.employeeId, x); });

  const rows: TeamRow[] = team.map((e) => {
    const st = selfStatus.get(e.id);
    const dev = devBy.get(e.id);
    return {
      id: e.id, name: e.fullName, role: e.jobRole ?? "—", meta: `${e.department ?? "—"} · ${e.jobLevel ?? "—"}`,
      selfStatus: st === "submitted" ? "Submitted" : st ? "In progress" : "Not started",
      mgrSubmitted: mgrSub.has(e.id),
      devRequest: dev ? { what: dev.what, why: dev.why, format: dev.format } : null,
      calibrated: calBy.get(e.id)?.cal ?? 0, sentBack: calBy.get(e.id)?.sb ?? 0,
    };
  });
  const w = survey ? windowState(survey) : { open: false, reason: null };

  return (
    <>
      {isFullAccess(user.role)
        ? <PageHeader title={t("Manager ratings")} subtitle={t("Rate any employee on their manager's behalf — for people without a manager, or whose manager hasn't rated them. These count as the manager rating, anchor the gap analysis and are logged under your name.")} />
        : <PageHeader title={t("Team assessments")} subtitle={t("Rate each of your reports on the skills and competencies their role requires. Your ratings anchor their gap analysis; the self-vs-manager difference is the perception gap.")} />}
      {cals.length > 0 && (
        <div className="card pad0" style={{ marginBottom: 16, borderLeft: "3px solid var(--brass)" }}>
          <div style={{ padding: "14px 20px 4px" }}>
            <h3>{t("Calibration from your department head")}</h3>
            <p style={{ color: "var(--muted)", fontSize: 12.5, margin: "2px 0 10px" }}>{t("Your original ratings are preserved. A send-back stays open until you update that rating; speak with {name} to discuss.", { name: cals[0].byName })}</p>
          </div>
          <table>
            <thead><tr><th>{t("Employee")}</th><th>{t("Item")}</th><th>{t("Action")}</th><th>{t("Original → calibrated")}</th><th>{t("Reason / comment")}</th><th>{t("By")}</th></tr></thead>
            <tbody>
              {cals.map((c) => (
                <tr key={c.id}>
                  <td style={{ fontWeight: 600 }}>{c.employeeName}</td>
                  <td>{c.itemName} <span className={`kindtag ${c.itemType}`}>{t(c.itemType)}</span></td>
                  <td>{c.action === "calibrate"
                    ? <span className="crit" style={{ background: "var(--brass-050)", color: "var(--brass-700)", borderColor: "var(--brass-200)" }}>{t("Calibrated")}</span>
                    : <span className="crit" style={{ background: "#eef1ee", color: "var(--muted)", borderColor: "#dde3de" }}>{t("Sent back — revise")}</span>}</td>
                  <td>{c.action === "calibrate" ? `${c.originalLevel} → ${c.calibratedLevel}` : t("{level} (yours, unchanged)", { level: c.originalLevel })}</td>
                  <td style={{ color: "var(--muted)", fontSize: 12 }}>&ldquo;{c.reason}&rdquo;</td>
                  <td style={{ color: "var(--muted)", whiteSpace: "nowrap" }}>{c.byName}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {!survey ? (
        <div className="emptybox"><div style={{ fontWeight: 600, color: "var(--ink)" }}>{t("The survey isn't open yet")}</div></div>
      ) : !survey.managerEnabled ? (
        <div className="emptybox"><div style={{ fontWeight: 600, color: "var(--ink)" }}>{t("No manager ratings this cycle")}</div><div>{t("This cycle's survey collects self-assessments only.")}</div></div>
      ) : rows.length === 0 ? (
        <div className="emptybox"><div style={{ fontWeight: 600, color: "var(--ink)" }}>{t("No direct reports")}</div><div>{t("No employees report to you in this cycle's data.")}</div></div>
      ) : (
        <ManagerAssessClient rows={rows} window={{ open: w.open, reason: w.reason ? t(w.reason) : w.reason }} />
      )}
    </>
  );
}

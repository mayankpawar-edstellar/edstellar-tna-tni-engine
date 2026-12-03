import Link from "next/link";
import { prisma } from "@/lib/db/prisma";
import { getActiveOrg } from "@/lib/org";
import { requireUser } from "@/lib/auth/session";
import { can, isFullAccess } from "@/lib/auth/rbac";
import { planInfo } from "@/lib/plan";
import { computeDashboard } from "@/lib/analysis/dashboard";
import { PageHeader } from "@/components/PageHeader";
import { DashboardClient } from "@/components/dashboard/DashboardClient";
import { getOrgSettings } from "@/lib/settings";
import { cycleFlow } from "@/lib/rules";
import { getT } from "@/lib/i18n/server";
import { tx } from "@/lib/i18n/config";

const STAGES = [
  { id: "setup", label: tx("Setup") }, { id: "import", label: tx("Import") }, { id: "framework", label: tx("Framework") },
  { id: "survey", label: tx("Survey") }, { id: "analysis", label: tx("Analysis") }, { id: "fgd", label: tx("Focus Groups") },
  { id: "tna", label: "TNA" }, { id: "tni", label: "TNI" }, { id: "roadmap", label: tx("Roadmap") }, { id: "calendar", label: tx("Calendar") },
];

// Cycle Dashboard (BRD v2.1 §7.6): the Admin portal home — two tabs, every figure live, every card
// linking to its source screen.
export async function DashboardView() {
  const user = await requireUser();
  const org = await getActiveOrg();
  const t = await getT();
  if (!org || !org.setupComplete) {
    return (
      <>
        <PageHeader title={t("Cycle dashboard")} subtitle={t("Start by setting up the organisation.")} />
        <div className="emptybox"><div style={{ fontWeight: 600, color: "var(--ink)" }}>{t("No cycle yet")}</div><div>{t("Set up the organisation to begin the TNA/TNI cycle.")}</div><Link href="/setup" className="btn" style={{ marginTop: 10, textDecoration: "none" }}>{t("Go to Organisation Setup")}</Link></div>
      </>
    );
  }
  if (!can(user.role, "dashboard.view", "V")) {
    return <><PageHeader title={t("Cycle dashboard")} subtitle={t("Programme Admin and HR Head view.")} /><div className="emptybox">{t("Your role does not have access to the cycle dashboard.")}</div></>;
  }

  const plan = await planInfo();
  const full = await computeDashboard(org.id);
  // Free trial: gap figures are part of the Enterprise full report — don't send them to the page.
  const data = plan.plan === "trial" ? { ...full, matrix: { ...full.matrix, records: {} }, domainGap: [], compGap: [] } : full;
  const [frameworkLocked, survey, themes, tna] = await Promise.all([
    prisma.frameworkVersion.findFirst({ where: { organisationId: org.id, current: true, status: "locked" } }),
    prisma.survey.findFirst({ where: { organisationId: org.id }, orderBy: { createdAt: "desc" } }),
    prisma.theme.count({ where: { organisationId: org.id } }),
    prisma.tnaReport.findUnique({ where: { organisationId: org.id }, select: { status: true } }),
  ]);
  const settings = await getOrgSettings(org.id);
  const flow = cycleFlow(settings);
  // Optional stages follow Organisation Setup → Cycle design.
  const stages = [
    ...STAGES.filter((s) => s.id !== "fgd" || flow.focusGroups),
  ];
  if (flow.otherAssessments) stages.splice(stages.findIndex((s) => s.id === "analysis") + 1, 0, { id: "other", label: tx("Other assessments") });
  const others = flow.otherAssessments ? settings.otherAssessments : [];
  const done = new Set<string>(["setup"]);
  if (others.length && others.every((a) => a.status === "Completed")) done.add("other");
  if (data.headcount.total > 0) done.add("import");
  if (frameworkLocked) done.add("framework");
  if (survey && survey.status !== "draft") done.add("survey");
  if (data.highlights.avgGap > 0 || data.highlights.c1Gaps > 0) done.add("analysis");
  if (themes > 0) done.add("fgd");
  if (tna?.status === "locked") done.add("tna");
  if (data.highlights.programmeCount > 0) done.add("tni");
  if (data.highlights.roadmapStatus === "locked") done.add("roadmap");
  if (data.highlights.calendar.status === "locked") done.add("calendar");

  return (
    <>
      <PageHeader title={t("Cycle dashboard")} subtitle={t("{org} — the framework, the workforce it applies to, and the highlights of this cycle. All figures are derived from live cycle data.", { org: org.name })}
        actions={<Link href="/gaps" className="btn ghost" style={{ textDecoration: "none" }}>{t("Open gap analysis")}</Link>} />
      <div className="card" style={{ marginBottom: 16 }}>
        <div className="cardhead"><h3>{t("Pipeline")}</h3><span className="chip">{t("{n} of {total} stages", { n: stages.filter((s) => done.has(s.id)).length, total: stages.length })}</span></div>
        <div className="rail">
          {stages.map((s) => <div key={s.id} className={`stage ${done.has(s.id) ? "done" : ""}`}><div className="bar" /><div className="t">{t(s.label)}</div></div>)}
        </div>
      </div>
      <DashboardClient data={data} upgrade={plan.plan === "trial" ? { canRequest: isFullAccess(user.role), requestedAt: plan.upgradeRequestedAt } : null} />
    </>
  );
}

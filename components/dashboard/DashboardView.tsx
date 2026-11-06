import Link from "next/link";
import { prisma } from "@/lib/db/prisma";
import { getActiveOrg } from "@/lib/org";
import { requireUser } from "@/lib/auth/session";
import { can } from "@/lib/auth/rbac";
import { computeDashboard } from "@/lib/analysis/dashboard";
import { PageHeader } from "@/components/PageHeader";
import { DashboardClient } from "@/components/dashboard/DashboardClient";

const STAGES = [
  { id: "setup", label: "Setup" }, { id: "import", label: "Import" }, { id: "framework", label: "Framework" },
  { id: "survey", label: "Survey" }, { id: "analysis", label: "Analysis" }, { id: "fgd", label: "Focus Groups" },
  { id: "tna", label: "TNA" }, { id: "tni", label: "TNI" }, { id: "roadmap", label: "Roadmap" }, { id: "calendar", label: "Calendar" },
];

// Cycle Dashboard (BRD v2.1 §7.6): the Admin portal home — two tabs, every figure live, every card
// linking to its source screen.
export async function DashboardView() {
  const user = await requireUser();
  const org = await getActiveOrg();
  if (!org || !org.setupComplete) {
    return (
      <>
        <PageHeader title="Cycle dashboard" subtitle="Start by setting up the organisation." />
        <div className="emptybox"><div style={{ fontWeight: 600, color: "var(--ink)" }}>No cycle yet</div><div>Set up the organisation to begin the TNA/TNI cycle.</div><Link href="/setup" className="btn" style={{ marginTop: 10, textDecoration: "none" }}>Go to Organisation Setup</Link></div>
      </>
    );
  }
  if (!can(user.role, "dashboard.view", "V")) {
    return <><PageHeader title="Cycle dashboard" subtitle="Programme Admin and HR Head view." /><div className="emptybox">Your role does not have access to the cycle dashboard.</div></>;
  }

  const data = await computeDashboard(org.id);
  const [frameworkLocked, survey, themes, tna] = await Promise.all([
    prisma.frameworkVersion.findFirst({ where: { organisationId: org.id, current: true, status: "locked" } }),
    prisma.survey.findFirst({ where: { organisationId: org.id }, orderBy: { createdAt: "desc" } }),
    prisma.theme.count({ where: { organisationId: org.id } }),
    prisma.tnaReport.findUnique({ where: { organisationId: org.id }, select: { status: true } }),
  ]);
  const done = new Set<string>(["setup"]);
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
      <PageHeader title="Cycle dashboard" subtitle={`${org.name} — the framework, the workforce it applies to, and the highlights of this cycle. All figures are derived from live cycle data.`}
        actions={<Link href="/gaps" className="btn ghost" style={{ textDecoration: "none" }}>Open gap analysis</Link>} />
      <div className="card" style={{ marginBottom: 16 }}>
        <div className="cardhead"><h3>Pipeline</h3><span className="chip">{done.size} of {STAGES.length} stages</span></div>
        <div className="rail">
          {STAGES.map((s) => <div key={s.id} className={`stage ${done.has(s.id) ? "done" : ""}`}><div className="bar" /><div className="t">{s.label}</div></div>)}
        </div>
      </div>
      <DashboardClient data={data} />
    </>
  );
}

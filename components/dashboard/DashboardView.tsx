import Link from "next/link";
import { prisma } from "@/lib/db/prisma";
import { getActiveOrg } from "@/lib/org";
import { computeTnaReport } from "@/lib/analysis/tna";
import { getProgrammes } from "@/lib/analysis/tni";
import { PageHeader } from "@/components/PageHeader";
import { Icon } from "@/components/Icon";

const STAGES = [
  { id: "setup", label: "Setup" }, { id: "import", label: "Import" }, { id: "framework", label: "Framework" },
  { id: "survey", label: "Survey" }, { id: "analysis", label: "Analysis" }, { id: "fgd", label: "Focus Groups" },
  { id: "tna", label: "TNA" }, { id: "tni", label: "TNI" }, { id: "roadmap", label: "Roadmap" }, { id: "calendar", label: "Calendar" },
];

export async function DashboardView() {
  const org = await getActiveOrg();
  if (!org || !org.setupComplete) {
    return (
      <>
        <PageHeader title="Cycle overview" subtitle="Start by setting up the organisation." />
        <div className="emptybox"><div style={{ fontWeight: 600, color: "var(--ink)" }}>No cycle yet</div><div>Set up the organisation to begin the TNA/TNI cycle.</div><Link href="/setup" className="btn" style={{ marginTop: 10, textDecoration: "none" }}>Go to Organisation Setup</Link></div>
      </>
    );
  }

  const [empCount, skills, comps, roles, domains, frameworkLocked, survey, themes, programmes, calPlan, tnaReport] = await Promise.all([
    prisma.employee.count({ where: { organisationId: org.id, active: true } }),
    prisma.skill.count({ where: { organisationId: org.id, retired: false } }),
    prisma.competency.count({ where: { organisationId: org.id, retired: false } }),
    prisma.role.count({ where: { organisationId: org.id } }),
    prisma.domain.count({ where: { organisationId: org.id } }),
    prisma.frameworkVersion.findFirst({ where: { organisationId: org.id, current: true, status: "locked" } }),
    prisma.survey.findFirst({ where: { organisationId: org.id } }),
    prisma.theme.count({ where: { organisationId: org.id } }),
    getProgrammes(org.id),
    prisma.calendarPlan.findUnique({ where: { organisationId: org.id } }),
    prisma.tnaReport.findUnique({ where: { organisationId: org.id } }),
  ]);
  const c1Skills = await prisma.skill.count({ where: { organisationId: org.id, retired: false, criticality: "C1" } });
  const report = await computeTnaReport(org.id);
  const byDept = await prisma.employee.groupBy({ by: ["department"], where: { organisationId: org.id, active: true }, _count: true });

  const done = new Set<string>();
  if (org.setupComplete) done.add("setup");
  if (empCount > 0) done.add("import");
  if (frameworkLocked) done.add("framework");
  if (survey && survey.status !== "draft") done.add("survey");
  if (report.ranked.length > 0) { done.add("analysis"); done.add("tna"); }
  if (themes > 0) done.add("fgd");
  if (programmes.length > 0) done.add("tni");
  if (calPlan) done.add("roadmap");
  if (calPlan?.status === "locked") done.add("calendar");

  const kpi = (v: React.ReactNode, l: string, sub?: string) => (
    <div className="kpi"><div className="lab">{l}</div><div className="val">{v}</div>{sub && <div className="d" style={{ fontSize: 11.5, color: "var(--muted-2)", marginTop: 5 }}>{sub}</div>}</div>
  );

  return (
    <>
      <PageHeader title="Cycle overview" subtitle={`${org.name} — the framework, the workforce it applies to, and the highlights of this cycle. All figures derived from live data.`}
        actions={<Link href="/gaps" className="btn ghost" style={{ textDecoration: "none" }}>Open gap analysis</Link>} />

      {/* Pipeline rail */}
      <div className="card" style={{ marginBottom: 16 }}>
        <div className="cardhead"><h3>Pipeline</h3><span className="chip">{done.size} of {STAGES.length} stages</span></div>
        <div className="rail">
          {STAGES.map((s) => (
            <div key={s.id} className={`stage ${done.has(s.id) ? "done" : ""}`}>
              <div className="bar" /><div className="t">{s.label}</div>
            </div>
          ))}
        </div>
      </div>

      <div className="grid" data-cols style={{ gridTemplateColumns: "repeat(4,1fr)", marginBottom: 16 }}>
        {kpi(empCount, "Employees in scope", `${byDept.length} departments`)}
        {kpi(<>{skills}<small style={{ fontSize: 15, color: "var(--muted-2)" }}> / {comps}</small></>, "Skills / competencies", `${domains} domains · ${roles} roles`)}
        {kpi(c1Skills, "Critical (C1) skills", frameworkLocked ? `Framework ${org.frameworkVersion} · locked` : "Framework draft")}
        {kpi(report.headline.avgGap || "—", "Average gap", `${report.headline.totalNeeds} ranked needs`)}
      </div>

      <div className="grid" data-cols style={{ gridTemplateColumns: "1.2fr 1fr", alignItems: "start" }}>
        <div className="card">
          <div className="cardhead"><h3>Top prioritised needs</h3><Link href="/tna" style={{ fontSize: 12, color: "var(--pine)", fontWeight: 600 }}>TNA report ›</Link></div>
          {report.ranked.length === 0 ? <p style={{ color: "var(--muted)", fontSize: 13 }}>Needs appear once the survey has ratings.</p> :
            report.ranked.slice(0, 6).map((n, i) => (
              <div key={n.itemKey} style={{ display: "flex", alignItems: "center", gap: 10, fontSize: 12.5, padding: "7px 0", borderBottom: "1px solid var(--line-2)" }}>
                <span className="serif" style={{ fontWeight: 600, color: "var(--muted-2)", width: 16 }}>{i + 1}</span>
                <div style={{ flex: 1 }}><div style={{ fontWeight: 600 }}>{n.name}</div><div style={{ fontSize: 11, color: "var(--muted)" }}>{n.domain || "competency"} · {n.headcount} people</div></div>
                <span className={`sev ${n.bandCls}`}>{n.band}</span>
                <span className="crit" style={n.criticality !== "C1" ? { background: "#eef1ee", borderColor: "#dde3de", color: "#5c6b64" } : {}}>{n.criticality}</span>
              </div>
            ))}
        </div>
        <div className="card">
          <div className="cardhead"><h3>Workforce by department</h3></div>
          <div className="hbars">
            {byDept.sort((a, b) => b._count - a._count).map((d) => {
              const max = Math.max(...byDept.map((x) => x._count));
              return <div className="hbar-row" key={d.department}><span className="hbar-lab">{d.department}</span><div className="hbar-track"><i style={{ width: `${(d._count / max) * 100}%`, background: "var(--pine)" }} /></div><span className="hbar-val">{d._count}</span></div>;
            })}
          </div>
          <div style={{ marginTop: 14, paddingTop: 12, borderTop: "1px solid var(--line-2)", display: "flex", gap: 16, flexWrap: "wrap", fontSize: 12.5 }}>
            <div><Icon name="messages" size={14} style={{ verticalAlign: -2 }} /> {themes} focus-group themes</div>
            <div><Icon name="list" size={14} style={{ verticalAlign: -2 }} /> {programmes.length} programmes</div>
            <div><Icon name="calendar" size={14} style={{ verticalAlign: -2 }} /> Calendar {calPlan?.status ?? "not drafted"}</div>
            <div><Icon name="file" size={14} style={{ verticalAlign: -2 }} /> TNA {tnaReport?.status ?? "not started"}</div>
          </div>
        </div>
      </div>
    </>
  );
}

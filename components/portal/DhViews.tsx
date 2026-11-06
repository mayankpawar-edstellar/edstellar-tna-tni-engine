import { prisma } from "@/lib/db/prisma";
import { getActiveOrg } from "@/lib/org";
import { requireUser } from "@/lib/auth/session";
import { employeeScopeWhere } from "@/lib/auth/scope";
import { computeEmployeeGaps, type EmployeeGap } from "@/lib/analysis/gaps";
import { calibrationQueue } from "@/lib/analysis/calibration";
import { PageHeader } from "@/components/PageHeader";
import { PathsView } from "@/components/paths/PathsView";
import { IdpView } from "@/components/idp/IdpView";
import { getGapAnchor } from "@/lib/analysis/gaps";
import { AnchorNote, GapValue } from "@/components/common/GapUi";
import type { GapAnchor } from "@/lib/rules";

type DeptEmp = Awaited<ReturnType<typeof prisma.employee.findMany>>[number] & { manager: { fullName: string } | null };

interface DeptData {
  orgId: string;
  anchor: GapAnchor;
  team: DeptEmp[];
  gaps: EmployeeGap[];
  mgrSubmitted: Set<string>;
  selfSubmitted: Set<string>;
  cals: { employeeId: string; action: string }[];
}

async function deptData(): Promise<DeptData | null> {
  const user = await requireUser();
  const org = await getActiveOrg();
  if (!org) return null;
  const scope = await employeeScopeWhere(user);
  const team = (await prisma.employee.findMany({
    where: { AND: [{ organisationId: org.id, active: true }, scope] },
    include: { manager: { select: { fullName: true } } },
    orderBy: { fullName: "asc" },
  })) as DeptEmp[];
  const ids = new Set(team.map((t) => t.id));
  const anchor = await getGapAnchor(org.id);
  const gaps = (await computeEmployeeGaps(org.id, { anchor })).filter((g) => ids.has(g.employeeId));
  const survey = await prisma.survey.findFirst({ where: { organisationId: org.id }, orderBy: { createdAt: "desc" } });
  const mgrSubmitted = new Set<string>();
  const selfSubmitted = new Set<string>();
  if (survey) {
    const resp = await prisma.surveyResponse.findMany({ where: { surveyId: survey.id, status: "submitted", employeeId: { in: [...ids] } }, select: { employeeId: true, raterType: true } });
    resp.forEach((r) => (r.raterType === "manager" ? mgrSubmitted : selfSubmitted).add(r.employeeId));
  }
  const cals = await prisma.ratingCalibration.findMany({ where: { organisationId: org.id, employeeId: { in: [...ids] } }, select: { employeeId: true, action: true } });
  return { orgId: org.id, anchor, team, gaps, mgrSubmitted, selfSubmitted, cals };
}

function topGap(gaps: EmployeeGap[], employeeId: string): EmployeeGap | null {
  return gaps.filter((g) => g.employeeId === employeeId && g.gap > 0).sort((a, b) => b.gap - a.gap)[0] ?? null;
}

// ---- Department overview (grouped by manager) ----
export async function DhHomeView() {
  const d = await deptData();
  if (!d) return <><PageHeader title="Department overview" subtitle="Your department." /><div className="emptybox">No cycle.</div></>;
  const user = await requireUser();
  const queue = await calibrationQueue(user, d.orgId, { all: false });
  // Teams grouped by manager (keyed by manager id so two managers with one name stay apart).
  const groups = new Map<string, { name: string; reports: DeptEmp[] }>();
  d.team.forEach((e) => {
    const k = e.managerId ?? "—";
    const g = groups.get(k) || { name: e.manager?.fullName ?? "No manager", reports: [] };
    g.reports.push(e); groups.set(k, g);
  });
  const managerCount = [...groups.keys()].filter((k) => k !== "—").length;
  const applied = d.cals.filter((c) => c.action === "calibrate").length;
  const sent = d.cals.filter((c) => c.action === "send_back").length;

  const kpi = (l: string, v: number, s: string) => (
    <div className="kpi"><div className="lab">{l}</div><div className="val">{v}{s && <small> {s}</small>}</div></div>
  );

  return (
    <>
      <div className="ph">
        <div><h1>Department overview</h1><p>Every team under you, in one place. You see all employees in your department, with drill-down; you oversee the managers who rate them.</p></div>
      </div>
      <div className="grid" data-cols style={{ gridTemplateColumns: "repeat(5,1fr)", marginBottom: 16 }}>
        {kpi("Department size", d.team.length, "people")}
        {kpi("Managers", managerCount, "")}
        {kpi("Ratings awaiting review", queue.counts.flagged, "open exceptions")}
        {kpi("Calibrations applied", applied, "")}
        {kpi("Send-backs", sent, "")}
      </div>
      <div style={{ display: "flex", justifyContent: "flex-end", marginBottom: 10 }}><AnchorNote anchor={d.anchor} /></div>
      {[...groups.entries()].map(([key, grp]) => {
        const reports = grp.reports;
        const rated = reports.filter((e) => d.mgrSubmitted.has(e.id)).length;
        const pct = reports.length ? Math.round((rated / reports.length) * 100) : 0;
        return (
          <div className="card pad0" style={{ marginBottom: 14 }} key={key}>
            <div style={{ padding: "14px 20px", borderBottom: "1px solid var(--line)", display: "flex", alignItems: "center", gap: 10 }}>
              <div><div style={{ fontWeight: 600 }}>{grp.name}</div><div style={{ fontSize: 11.5, color: "var(--muted)" }}>{key === "—" ? "No manager on record" : "Manager"} · {reports.length} report{reports.length !== 1 ? "s" : ""}</div></div>
              <span style={{ marginLeft: "auto", fontSize: 11.5, color: "var(--muted)" }}>Rating completion: {rated} of {reports.length} ({pct}%)</span>
            </div>
            <table>
              <thead><tr><th>Name</th><th>Role</th><th>Top development area</th><th>Manager rating</th><th></th></tr></thead>
              <tbody>
                {reports.map((e) => {
                  const top = topGap(d.gaps, e.id);
                  const done = d.mgrSubmitted.has(e.id);
                  return (
                    <tr key={e.id}>
                      <td style={{ fontWeight: 600 }}>{e.fullName}<div style={{ fontSize: 11, color: "var(--muted-2)", fontWeight: 500 }}>{[e.department, e.jobLevel].filter(Boolean).join(" · ")}</div></td>
                      <td style={{ color: "var(--muted)" }}>{e.jobRole ?? "—"}</td>
                      <td>{top ? <>{top.name} <GapValue gap={top.gap} /></> : "—"}</td>
                      <td>{done ? <span className="ustatus Active">✓ Submitted</span> : <span className="ustatus Invited">Pending</span>}</td>
                      <td>{done ? <a className="btn ghost" style={{ padding: "6px 12px" }} href={`/dh_calibration?emp=${encodeURIComponent(e.fullName)}`}>Review ratings ›</a> : <span style={{ fontSize: 11.5, color: "var(--muted-2)" }}>Awaiting manager</span>}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        );
      })}
    </>
  );
}

// ---- Department roster ----
export async function DhAssessView() {
  const d = await deptData();
  if (!d) return <><PageHeader title="Team assessments" subtitle="Your department." /><div className="emptybox">No cycle.</div></>;
  const calByEmp = new Map<string, { cal: number; sb: number }>();
  d.cals.forEach((c) => { const e = calByEmp.get(c.employeeId) || { cal: 0, sb: 0 }; if (c.action === "calibrate") e.cal++; else e.sb++; calByEmp.set(c.employeeId, e); });
  const managers = new Set(d.team.map((e) => e.manager?.fullName ?? "—"));
  return (
    <>
      <div className="ph"><div><h1>Team assessments</h1><p>Every employee in your department and the state of their assessment. Open anyone to review their manager&apos;s ratings and calibrate where needed. Employees self-assess; their manager rates them; you provide oversight.</p></div></div>
      <div className="card pad0">
        <div style={{ padding: "16px 20px", borderBottom: "1px solid var(--line)" }}><h3>Department roster</h3><p style={{ color: "var(--muted)", fontSize: 12.5, margin: "2px 0 0" }}>{d.team.length} people across {managers.size} teams</p></div>
        <table>
          <thead><tr><th>Name</th><th>Manager</th><th>Role</th><th>Self</th><th>Manager rating</th><th>Calibrated</th><th></th></tr></thead>
          <tbody>
            {d.team.map((e) => {
              const done = d.mgrSubmitted.has(e.id);
              const c = calByEmp.get(e.id);
              return (
                <tr key={e.id}>
                  <td style={{ fontWeight: 600 }}>{e.fullName}<div style={{ fontSize: 11, color: "var(--muted-2)", fontWeight: 500 }}>{[e.department, e.jobLevel].filter(Boolean).join(" · ")}</div></td>
                  <td style={{ color: "var(--muted)" }}>{e.manager?.fullName ?? "—"}</td>
                  <td style={{ color: "var(--muted)" }}>{e.jobRole ?? "—"}</td>
                  <td>{d.selfSubmitted.has(e.id) ? <span className="ustatus Active">✓ Submitted</span> : <span className="ustatus Invited">Pending</span>}</td>
                  <td>{done ? <span className="ustatus Active">✓ Submitted</span> : <span className="ustatus Invited">Pending</span>}</td>
                  <td>{c?.cal || c?.sb ? <span style={{ display: "inline-flex", gap: 4 }}>{c.cal ? <span className="crit" style={{ background: "var(--brass-050)", color: "var(--brass-700)", borderColor: "var(--brass-200)" }}>{c.cal} calibrated</span> : null}{c.sb ? <span className="crit" style={{ background: "#eef1ee", color: "var(--muted)", borderColor: "#dde3de" }}>{c.sb} sent back</span> : null}</span> : <span style={{ color: "var(--muted-2)" }}>—</span>}</td>
                  <td>{done ? <a className="btn ghost" style={{ padding: "6px 12px" }} href={`/dh_calibration?emp=${encodeURIComponent(e.fullName)}`}>Open ratings ›</a> : <span style={{ fontSize: 11.5, color: "var(--muted-2)" }}>Awaiting manager</span>}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </>
  );
}

// ---- Department gaps (shared areas across teams; calibrated marks shown) ----
export async function DhGapsView() {
  const d = await deptData();
  if (!d) return <><PageHeader title="Department gaps" subtitle="Your department." /><div className="emptybox">No cycle.</div></>;
  const agg = new Map<string, { name: string; itemType: string; n: number; sum: number; cal: boolean }>();
  d.gaps.filter((g) => g.gap > 0).forEach((g) => {
    const k = `${g.itemType}:${g.itemKey}`;
    const e = agg.get(k) || { name: g.name, itemType: g.itemType, n: 0, sum: 0, cal: false };
    e.n++; e.sum += g.gap; if (g.calibrated) e.cal = true; agg.set(k, e);
  });
  const rows = [...agg.values()].map((r) => ({ ...r, avg: r.sum / r.n })).sort((a, b) => b.n - a.n || b.avg - a.avg);
  return (
    <>
      <div className="ph"><div><h1>Department gaps</h1><p>The shared development areas across every team in your department — where a department-wide programme may beat scattered individual training. Calibrated ratings are applied here and marked.</p></div></div>
      <div className="card pad0">
        <div style={{ padding: "16px 20px 12px", display: "flex", alignItems: "center" }}><div><h3>Shared gaps across {d.team.length} people</h3><p style={{ color: "var(--muted)", fontSize: 12.5, margin: "2px 0 0" }}>{rows.length} distinct areas · items carrying a Department Head calibration are marked</p></div><span style={{ marginLeft: "auto" }}><AnchorNote anchor={d.anchor} /></span></div>
        {rows.length === 0 ? <div className="emptybox">No gaps for your department yet.</div> : (
          <table>
            <thead><tr><th>Skill / competency</th><th>People with gap</th><th>Average gap</th></tr></thead>
            <tbody>{rows.map((r, i) => (
              <tr key={i}><td style={{ fontWeight: 600 }}>{r.name} <span className={`kindtag ${r.itemType}`}>{r.itemType}</span>{r.cal && <span className="crit" style={{ background: "var(--brass-050)", color: "var(--brass-700)", borderColor: "var(--brass-200)", fontSize: 9, marginLeft: 4 }}>calibrated</span>}</td><td>{r.n} of {d.team.length}</td><td><GapValue gap={r.avg} /></td></tr>
            ))}</tbody>
          </table>
        )}
      </div>
    </>
  );
}

// ---- Department plans (roster of development plans) ----
export async function DhPlansView({ emp }: { emp?: string } = {}) {
  const d = await deptData();
  if (!d) return <><PageHeader title="Department plans" subtitle="Your department." /><div className="emptybox">No cycle.</div></>;
  return <IdpView scopeIds={d.team.map((e) => e.id)} title="Department plans" initialEmployeeId={emp} />;
}

// ---- Department learning paths (scoped person picker) ----
export async function DhPathsView({ emp }: { emp?: string } = {}) {
  const d = await deptData();
  if (!d) return <><PageHeader title="Department learning paths" subtitle="Your department." /><div className="emptybox">No cycle.</div></>;
  return <PathsView scopeIds={d.team.map((e) => e.id)} initialEmployeeId={emp} />;
}

import { prisma } from "@/lib/db/prisma";
import { getActiveOrg } from "@/lib/org";
import { requireUser } from "@/lib/auth/session";
import { employeeScopeWhere } from "@/lib/auth/scope";
import { computeEmployeeGaps, type EmployeeGap } from "@/lib/analysis/gaps";
import { PageHeader } from "@/components/PageHeader";
import { PathsView } from "@/components/paths/PathsView";
import { LEVEL_NAME, levelLabel } from "@/lib/constants";

function heat(gap: number): string {
  if (gap >= 2) return "var(--g-crit)";
  if (gap >= 1.3) return "var(--g-hi)";
  if (gap >= 0.7) return "var(--g-mod)";
  return "var(--g-ok)";
}
function interventionFor(itemType: string, gap: number): string {
  if (itemType === "competency") return "Coaching + on-the-job";
  if (gap >= 2) return "Formal training";
  if (gap >= 1) return "On-the-job";
  return "Mentoring";
}

async function myGaps(): Promise<{ empId: string | null; name: string; meta: string; gaps: EmployeeGap[] } | null> {
  const user = await requireUser();
  const org = await getActiveOrg();
  if (!org || !user.employeeId) return null;
  const emp = await prisma.employee.findUnique({ where: { id: user.employeeId } });
  if (!emp) return null;
  const gaps = (await computeEmployeeGaps(org.id)).filter((g) => g.employeeId === user.employeeId);
  return { empId: emp.id, name: emp.fullName, meta: `${emp.jobRole} · ${emp.department} · ${emp.jobLevel}`, gaps };
}

function noEmployee(title: string, subtitle: string) {
  return <><PageHeader title={title} subtitle={subtitle} /><div className="emptybox"><div style={{ fontWeight: 600, color: "var(--ink)" }}>No employee record linked</div><div>Ask the Programme Admin to link your account to an employee record.</div></div></>;
}

// ------- Employee -------
export async function MeGapsView() {
  const data = await myGaps();
  if (!data) return noEmployee("My skills & gaps", "Your proficiency against your role.");
  const withGap = data.gaps.filter((g) => g.gap > 0).sort((a, b) => b.gap - a.gap);
  return (
    <>
      <PageHeader title="My skills & gaps" subtitle="Your current proficiency against the level your role requires. Only you and your line see this." />
      <div style={{ fontSize: 13, color: "var(--muted)", marginBottom: 14 }}>{data.name} · {data.meta}</div>
      {data.gaps.length === 0 ? <div className="emptybox">No assessment data yet — complete your self-assessment first.</div> : (
        <div className="card pad0">
          <table><thead><tr><th>Skill / competency</th><th>Required</th><th>Your level</th><th>Gap</th></tr></thead>
            <tbody>{data.gaps.sort((a, b) => b.gap - a.gap).map((g, i) => (
              <tr key={i}><td style={{ fontWeight: 600 }}>{g.name}</td><td><span className="lvlbadge">{LEVEL_NAME[g.required]}</span></td><td><span className="lvlbadge">{levelLabel(g.current)}</span></td><td className="gapnum" style={{ color: heat(g.gap) }}>{g.gap > 0 ? g.gap.toFixed(1) : "—"}</td></tr>
            ))}</tbody></table>
        </div>
      )}
      {withGap.length > 0 && <p style={{ color: "var(--muted-2)", fontSize: 11.5, marginTop: 10 }}>Anchored on your manager&apos;s rating where available. {withGap.length} development area{withGap.length !== 1 ? "s" : ""}.</p>}
    </>
  );
}

export async function MePlanView() {
  const data = await myGaps();
  if (!data) return noEmployee("My development plan", "Your plan for this cycle.");
  const needs = data.gaps.filter((g) => g.gap > 0).sort((a, b) => b.gap - a.gap);
  return (
    <>
      <PageHeader title="My development plan" subtitle="Your individual development plan for this cycle, built from your prioritised gaps." />
      {needs.length === 0 ? <div className="emptybox">No development needs identified yet.</div> : (
        <div className="card pad0">
          <table><thead><tr><th>Development area</th><th>Current</th><th>Target</th><th>Intervention</th></tr></thead>
            <tbody>{needs.map((g, i) => (
              <tr key={i}><td style={{ fontWeight: 600 }}>{g.name}</td><td><span className="lvlbadge">{levelLabel(g.current)}</span></td><td><span className="lvlbadge">{LEVEL_NAME[g.required]}</span></td><td style={{ color: "var(--muted)" }}>{interventionFor(g.itemType, g.gap)}</td></tr>
            ))}</tbody></table>
        </div>
      )}
    </>
  );
}

export async function MePathView() {
  const user = await requireUser();
  if (!user.employeeId) return noEmployee("My learning path", "Your sequenced path.");
  return <PathsView fixedEmployeeId={user.employeeId} />;
}

// ------- Manager / Dept Head -------
async function teamGaps() {
  const user = await requireUser();
  const org = await getActiveOrg();
  if (!org) return null;
  const scope = await employeeScopeWhere(user);
  const team = await prisma.employee.findMany({ where: { AND: [{ organisationId: org.id, active: true }, scope] }, orderBy: { fullName: "asc" } });
  const ids = new Set(team.map((t) => t.id));
  const gaps = (await computeEmployeeGaps(org.id)).filter((g) => ids.has(g.employeeId));
  return { team, ids: [...ids], gaps };
}

export async function MgrHomeView() {
  const t = await teamGaps();
  if (!t) return <div className="emptybox">No cycle.</div>;
  const withGap = t.gaps.filter((g) => g.gap > 0);
  const avg = withGap.length ? (withGap.reduce((a, g) => a + g.gap, 0) / withGap.length).toFixed(1) : "0";
  const assessed = new Set(t.gaps.map((g) => g.employeeId)).size;
  return (
    <>
      <PageHeader title="Team overview" subtitle="Your team's assessment status, gaps and plans at a glance." />
      <div className="grid" data-cols style={{ gridTemplateColumns: "repeat(4,1fr)" }}>
        <div className="kpi"><div className="lab">Team size</div><div className="val">{t.team.length}</div></div>
        <div className="kpi"><div className="lab">Assessed</div><div className="val">{assessed}<small> of {t.team.length}</small></div></div>
        <div className="kpi"><div className="lab">Avg gap</div><div className="val">{avg}</div></div>
        <div className="kpi"><div className="lab">Development areas</div><div className="val">{withGap.length}</div></div>
      </div>
    </>
  );
}

export async function MgrGapsView() {
  const t = await teamGaps();
  if (!t) return <div className="emptybox">No cycle.</div>;
  return (
    <>
      <PageHeader title="Team gaps" subtitle="Skill and competency gaps for your direct reports." />
      {t.gaps.filter((g) => g.gap > 0).length === 0 ? <div className="emptybox">No gaps for your team yet.</div> : (
        <div className="card pad0">
          <table><thead><tr><th>Employee</th><th>Skill / competency</th><th>Required</th><th>Current</th><th>Gap</th><th>Crit</th></tr></thead>
            <tbody>{t.gaps.filter((g) => g.gap > 0).sort((a, b) => b.gap - a.gap).map((g, i) => (
              <tr key={i}><td style={{ fontWeight: 600 }}>{g.employeeName}</td><td>{g.name}</td><td>{g.required}</td><td>{g.current}</td><td className="gapnum" style={{ color: heat(g.gap) }}>{g.gap.toFixed(1)}</td><td><span className="crit" style={g.criticality !== "C1" ? { background: "#eef1ee", borderColor: "#dde3de", color: "#5c6b64" } : {}}>{g.criticality}</span></td></tr>
            ))}</tbody></table>
        </div>
      )}
    </>
  );
}

export async function MgrPlansView() {
  const t = await teamGaps();
  if (!t) return <div className="emptybox">No cycle.</div>;
  const byEmp = new Map<string, { name: string; role: string; needs: number }>();
  t.gaps.filter((g) => g.gap > 0).forEach((g) => { const e = byEmp.get(g.employeeId) || { name: g.employeeName, role: g.role, needs: 0 }; e.needs++; byEmp.set(g.employeeId, e); });
  return (
    <>
      <PageHeader title="Team plans" subtitle="Development plans for your reports — review and edit." />
      {byEmp.size === 0 ? <div className="emptybox">No plans yet.</div> : (
        <div className="card pad0">
          <table><thead><tr><th>Employee</th><th>Role</th><th>Development areas</th></tr></thead>
            <tbody>{[...byEmp.values()].map((e, i) => <tr key={i}><td style={{ fontWeight: 600 }}>{e.name}</td><td style={{ color: "var(--muted)" }}>{e.role}</td><td>{e.needs}</td></tr>)}</tbody></table>
        </div>
      )}
    </>
  );
}

export async function MgrPathsView() {
  const t = await teamGaps();
  if (!t) return <div className="emptybox">No cycle.</div>;
  return <PathsView scopeIds={t.ids} />;
}

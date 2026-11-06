import { prisma } from "@/lib/db/prisma";
import { getActiveOrg } from "@/lib/org";
import { requireUser } from "@/lib/auth/session";
import { employeeScopeWhere } from "@/lib/auth/scope";
import { computeEmployeeGaps, type EmployeeGap } from "@/lib/analysis/gaps";
import { getOrgSettings } from "@/lib/settings";
import { levelWithName, type GapAnchor } from "@/lib/rules";
import { PageHeader } from "@/components/PageHeader";
import { PathsView } from "@/components/paths/PathsView";
import { IdpView } from "@/components/idp/IdpView";
import { AnchorNote, GapValue, GapBandChip } from "@/components/common/GapUi";

async function myGaps(): Promise<{ empId: string; name: string; meta: string; gaps: EmployeeGap[]; showManager: boolean; anchor: GapAnchor } | null> {
  const user = await requireUser();
  const org = await getActiveOrg();
  if (!org || !user.employeeId) return null;
  const emp = await prisma.employee.findUnique({ where: { id: user.employeeId } });
  if (!emp) return null;
  const settings = await getOrgSettings(org.id);
  const gaps = (await computeEmployeeGaps(org.id, { anchor: settings.gapAnchor })).filter((g) => g.employeeId === user.employeeId);
  return {
    empId: emp.id, name: emp.fullName, meta: [emp.jobRole, emp.department, emp.jobLevel].filter(Boolean).join(" · "),
    gaps, showManager: settings.managerRatingVisible, anchor: settings.gapAnchor,
  };
}

function noEmployee(title: string, subtitle: string) {
  return <><PageHeader title={title} subtitle={subtitle} /><div className="emptybox"><div style={{ fontWeight: 600, color: "var(--ink)" }}>No employee record linked</div><div>Ask the Programme Admin to link your account to an employee record.</div></div></>;
}

const kpi = (lab: string, val: React.ReactNode, sub?: React.ReactNode) => (
  <div className="kpi"><div className="lab">{lab}</div><div className="val">{val}{sub != null && <small> {sub}</small>}</div></div>
);
const kindTag = (t: string) => <span className={`kindtag ${t}`}>{t}</span>;

// ------- Employee -------
// BRD §11 (v2.1): areas to develop, biggest gap, strengths met, and the employee's gaps (gap > 0)
// largest first. §11.4: while manager-rating visibility is off, the employee sees only their self
// rating, the required level and the gap band — never the anchored current level or a gap number.
export async function MeGapsView() {
  const data = await myGaps();
  if (!data) return noEmployee("My skills & gaps", "Your proficiency against your role.");
  const withGap = data.gaps.filter((g) => g.gap > 0).sort((a, b) => b.gap - a.gap);
  const met = data.gaps.filter((g) => g.gap <= 0);
  const top = withGap[0] ?? null;
  const show = data.showManager;
  return (
    <>
      <PageHeader title="My skills & gaps" subtitle="Where you stand against the level your role requires, and where to develop first." />
      <div style={{ fontSize: 13, color: "var(--muted)", marginBottom: 14 }}>{data.name}{data.meta && ` · ${data.meta}`}</div>
      {data.gaps.length === 0 ? <div className="emptybox">No assessment data yet — complete your self-assessment first.</div> : (
        <>
          <div className="grid" data-cols style={{ gridTemplateColumns: "repeat(3,1fr)", marginBottom: 16 }}>
            {kpi("Areas to develop", withGap.length, `of ${data.gaps.length}`)}
            <div className="kpi">
              <div className="lab">Biggest gap</div>
              {top ? (
                <div style={{ marginTop: 8 }}>
                  <div style={{ fontWeight: 600, fontSize: 14, marginBottom: 6 }}>{top.name}</div>
                  {show ? <span style={{ fontSize: 22 }}><GapValue gap={top.gap} /></span> : <GapBandChip gap={top.gap} />}
                </div>
              ) : <div className="val">—</div>}
            </div>
            {kpi("Strengths met", met.length, "at or above required")}
          </div>
          <div className="card pad0">
            <div style={{ padding: "16px 20px 12px", display: "flex", alignItems: "center", gap: 10 }}>
              <div><h3>Your development areas</h3><p style={{ color: "var(--muted)", fontSize: 12.5, margin: "2px 0 0" }}>Largest first</p></div>
              {show && <AnchorNote anchor={data.anchor} style={{ marginLeft: "auto" }} />}
            </div>
            {withGap.length === 0 ? <div className="emptybox">You meet the required level on every assessed item.</div> : (
              <table>
                <thead><tr><th>Skill / competency</th><th>Your self rating</th><th>Required</th>{show && <th>Current level</th>}{show && <th>Gap</th>}<th>Gap band</th></tr></thead>
                <tbody>{withGap.map((g) => (
                  <tr key={`${g.itemType}:${g.itemKey}`}>
                    <td style={{ fontWeight: 600 }}>{g.name} {kindTag(g.itemType)}</td>
                    <td>{g.self != null ? <span className="lvlbadge">{levelWithName(g.self)}</span> : <span style={{ color: "var(--muted-2)" }}>Not rated</span>}</td>
                    <td><span className="lvlbadge">{levelWithName(g.required)}</span></td>
                    {show && <td><span className="lvlbadge">{levelWithName(g.current)}</span></td>}
                    {show && <td><GapValue gap={g.gap} /></td>}
                    <td><GapBandChip gap={g.gap} /></td>
                  </tr>
                ))}</tbody>
              </table>
            )}
          </div>
          {met.length > 0 && (
            <div className="card" style={{ marginTop: 14 }}>
              <h3 style={{ marginBottom: 6 }}>Strengths met</h3>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>{met.map((g) => <span key={`${g.itemType}:${g.itemKey}`} className="chip">{g.name}</span>)}</div>
            </div>
          )}
        </>
      )}
      <p style={{ color: "var(--muted-2)", fontSize: 11.5, marginTop: 10 }}>
        Who can see this profile: you, your manager, your Department Head and HR.
        {show ? " Your current level follows the organisation's gap anchor, with calibrated ratings taking precedence." : " The gap band reflects your manager's rating and any calibration; the rating itself is not shown here."}
        {" "}Your development plan is in <a href="/me_plan">My development plan</a>; your sequenced steps are in <a href="/me_path">My learning path</a>.
      </p>
    </>
  );
}

export async function MePlanView() {
  const user = await requireUser();
  if (!user.employeeId) return noEmployee("My development plan", "Your plan for this cycle.");
  return <IdpView fixedEmployeeId={user.employeeId} title="My development plan" />;
}

export async function MePathView() {
  const user = await requireUser();
  if (!user.employeeId) return noEmployee("My learning path", "Your sequenced path.");
  return <PathsView fixedEmployeeId={user.employeeId} />;
}

// ------- Manager -------
type TeamEmp = { id: string; fullName: string; jobRole: string | null; department: string | null; jobLevel: string | null };

async function teamGaps() {
  const user = await requireUser();
  const org = await getActiveOrg();
  if (!org) return null;
  const scope = await employeeScopeWhere(user);
  const team: TeamEmp[] = await prisma.employee.findMany({
    where: { AND: [{ organisationId: org.id, active: true }, scope] },
    select: { id: true, fullName: true, jobRole: true, department: true, jobLevel: true },
    orderBy: { fullName: "asc" },
  });
  const ids = team.map((t) => t.id);
  const idSet = new Set(ids);
  const settings = await getOrgSettings(org.id);
  const gaps = (await computeEmployeeGaps(org.id, { anchor: settings.gapAnchor })).filter((g) => idSet.has(g.employeeId));
  return { orgId: org.id, team, ids, gaps, anchor: settings.gapAnchor };
}

/** Manager ratings submitted for these employees in the current survey. */
async function managerSubmitted(orgId: string, ids: string[]): Promise<Set<string>> {
  const survey = await prisma.survey.findFirst({ where: { organisationId: orgId }, orderBy: { createdAt: "desc" } });
  if (!survey || !ids.length) return new Set();
  const resp = await prisma.surveyResponse.findMany({ where: { surveyId: survey.id, raterType: "manager", status: "submitted", employeeId: { in: ids } }, select: { employeeId: true } });
  return new Set(resp.map((r) => r.employeeId));
}

/** Plan status per employee, from tracked IDP items and the saved learning path. */
async function planStatuses(orgId: string, ids: string[], gaps: EmployeeGap[]): Promise<Map<string, string>> {
  const [items, paths] = await Promise.all([
    prisma.idpItem.findMany({ where: { organisationId: orgId, employeeId: { in: ids } }, select: { employeeId: true, status: true } }),
    prisma.learningPath.findMany({ where: { organisationId: orgId, employeeId: { in: ids } }, select: { employeeId: true, _count: { select: { steps: true } } } }),
  ]);
  const out = new Map<string, string>();
  for (const id of ids) {
    const needs = gaps.some((g) => g.employeeId === id && g.gap > 0);
    const mine = items.filter((i) => i.employeeId === id);
    const path = paths.find((p) => p.employeeId === id);
    let s: string;
    if (!needs) s = "No development needs";
    else if (mine.length && mine.every((i) => i.status === "Done")) s = "Complete";
    else if (mine.some((i) => i.status === "In progress" || i.status === "Done")) s = "In progress";
    else if (path && path._count.steps > 0) s = "Path ready";
    else s = "Draft";
    out.set(id, s);
  }
  return out;
}

function topGap(gaps: EmployeeGap[], employeeId: string): EmployeeGap | null {
  return gaps.filter((g) => g.employeeId === employeeId && g.gap > 0).sort((a, b) => b.gap - a.gap)[0] ?? null;
}

const PLAN_CLASS: Record<string, string> = { Complete: "Active", "In progress": "Active", "Path ready": "Invited", Draft: "Invited", "No development needs": "Deactivated" };

export async function MgrHomeView() {
  const t = await teamGaps();
  if (!t) return <><PageHeader title="Team overview" subtitle="Your team." /><div className="emptybox">No cycle.</div></>;
  const [submitted, plans] = await Promise.all([managerSubmitted(t.orgId, t.ids), planStatuses(t.orgId, t.ids, t.gaps)]);
  const active = [...plans.values()].filter((s) => s !== "No development needs" && s !== "Complete").length;
  return (
    <>
      <PageHeader title="Team overview" subtitle="Your direct reports' assessment status, top development areas and plans at a glance." />
      <div className="grid" data-cols style={{ gridTemplateColumns: "repeat(3,1fr)", marginBottom: 16 }}>
        {kpi("Team size", t.team.length, "direct reports")}
        {kpi("Manager ratings submitted", submitted.size, `of ${t.team.length}`)}
        {kpi("Active plans", active)}
      </div>
      {t.team.length === 0 ? <div className="emptybox">No direct reports are linked to you yet.</div> : (
        <div className="card pad0">
          <div style={{ padding: "16px 20px 12px", display: "flex", alignItems: "center" }}>
            <h3>Direct reports</h3>
            <span style={{ marginLeft: "auto" }}><AnchorNote anchor={t.anchor} /></span>
          </div>
          <table>
            <thead><tr><th>Name</th><th>Role</th><th>Top development area</th><th>Gap</th><th>Manager rating</th><th>Plan status</th><th></th></tr></thead>
            <tbody>{t.team.map((e) => {
              const top = topGap(t.gaps, e.id);
              const plan = plans.get(e.id) ?? "Draft";
              return (
                <tr key={e.id}>
                  <td style={{ fontWeight: 600 }}>{e.fullName}{e.jobLevel && <div style={{ fontSize: 11, color: "var(--muted-2)", fontWeight: 500 }}>{e.jobLevel}</div>}</td>
                  <td style={{ color: "var(--muted)" }}>{e.jobRole ?? "—"}</td>
                  <td>{top ? <>{top.name} {kindTag(top.itemType)}</> : "—"}</td>
                  <td>{top ? <GapValue gap={top.gap} /> : "—"}</td>
                  <td>{submitted.has(e.id) ? <span className="ustatus Active">Submitted</span> : <a className="ustatus Invited" href="/mgr_assess">Pending</a>}</td>
                  <td><span className={`ustatus ${PLAN_CLASS[plan] ?? "Invited"}`}>{plan}</span></td>
                  <td style={{ whiteSpace: "nowrap" }}>{plan !== "No development needs" && <><a className="btn ghost" style={{ padding: "6px 12px" }} href={`/mgr_plans?emp=${e.id}`}>Plan ›</a> <a className="expandbtn" href={`/mgr_paths?emp=${e.id}`}>Learning path</a></>}</td>
                </tr>
              );
            })}</tbody>
          </table>
        </div>
      )}
    </>
  );
}

// Team gaps (BRD §11, v2.1): each item where any report has a gap, "n of N" reports carrying it and
// the average gap, sorted by count then average.
export async function MgrGapsView() {
  const t = await teamGaps();
  if (!t) return <><PageHeader title="Team gaps" subtitle="Your team." /><div className="emptybox">No cycle.</div></>;
  const agg = new Map<string, { name: string; itemType: string; criticality: string; n: number; sum: number; who: string[] }>();
  t.gaps.filter((g) => g.gap > 0).forEach((g) => {
    const k = `${g.itemType}:${g.itemKey}`;
    const e = agg.get(k) || { name: g.name, itemType: g.itemType, criticality: g.criticality, n: 0, sum: 0, who: [] };
    e.n++; e.sum += g.gap; e.who.push(g.employeeName); agg.set(k, e);
  });
  const rows = [...agg.values()].map((r) => ({ ...r, avg: r.sum / r.n })).sort((a, b) => b.n - a.n || b.avg - a.avg);
  const N = t.team.length;
  return (
    <>
      <PageHeader title="Team gaps" subtitle="The development areas across your direct reports — shared gaps first." />
      {rows.length === 0 ? <div className="emptybox">No gaps for your team yet.</div> : (
        <div className="card pad0">
          <div style={{ padding: "16px 20px 12px", display: "flex", alignItems: "center" }}>
            <div><h3>Gaps across {N} report{N !== 1 ? "s" : ""}</h3><p style={{ color: "var(--muted)", fontSize: 12.5, margin: "2px 0 0" }}>{rows.length} distinct areas · sorted by how many reports carry the gap, then average gap</p></div>
            <span style={{ marginLeft: "auto" }}><AnchorNote anchor={t.anchor} /></span>
          </div>
          <table><thead><tr><th>Skill / competency</th><th>Reports with gap</th><th>Average gap</th><th>Crit</th></tr></thead>
            <tbody>{rows.map((r, i) => (
              <tr key={i}>
                <td style={{ fontWeight: 600 }}>{r.name} {kindTag(r.itemType)}<div style={{ fontSize: 11, color: "var(--muted-2)", fontWeight: 500 }}>{r.who.join(", ")}</div></td>
                <td>{r.n} of {N}</td>
                <td><GapValue gap={r.avg} /></td>
                <td><span className="crit" style={r.criticality !== "C1" ? { background: "#eef1ee", borderColor: "#dde3de", color: "#5c6b64" } : {}}>{r.criticality}</span></td>
              </tr>
            ))}</tbody></table>
        </div>
      )}
    </>
  );
}

export async function MgrPlansView({ emp }: { emp?: string } = {}) {
  const t = await teamGaps();
  if (!t) return <div className="emptybox">No cycle.</div>;
  return <IdpView scopeIds={t.ids} title="Team plans" initialEmployeeId={emp} />;
}

export async function MgrPathsView({ emp }: { emp?: string } = {}) {
  const t = await teamGaps();
  if (!t) return <div className="emptybox">No cycle.</div>;
  return <PathsView scopeIds={t.ids} initialEmployeeId={emp} />;
}

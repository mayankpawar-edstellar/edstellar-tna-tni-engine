"use client";
import { useMemo, useState } from "react";
import Link from "next/link";
import type { ItemGap, MatrixData, PerceptionRow, EmployeeProfile } from "@/lib/analysis/gaps";

export interface GapData {
  departments: string[];
  scale: { level: number; name: string; descriptor: string }[];
  employees: { id: string; name: string; dept: string }[];
  items: (ItemGap & { triangulation: string | null; theme: { name: string; direction: string | null; rootCause: string } | null; coverage: number; rated: number })[];
  matrixSkills: MatrixData;
  matrixComps: MatrixData;
  perception: PerceptionRow[];
  drill: Record<string, { employeeId: string; name: string; dept: string; role: string; required: number; self: number | null; manager: number | null; current: number; gap: number }[]>;
  itemDepts: Record<string, string[]>;
  roleDepts: Record<string, string[]>;
  perceptionDist: { aligned: number; over: number; under: number };
  /** Confirmed focus-group themes with a facilitator verdict (item null = net-new). */
  themes: { name: string; item: string | null; direction: string; rootCause: string }[];
}

function heatColor(gap: number): string {
  if (gap >= 2) return "var(--g-crit)";
  if (gap >= 1.3) return "var(--g-hi)";
  if (gap >= 0.7) return "var(--g-mod)";
  return "var(--g-ok)";
}
const reqColor = ["#dfe8e3", "#a9cbb8", "#7bb298", "#4e8f6f", "#2f6d52"]; // L1..L5
const DIRCLS: Record<string, string> = { Corroborates: "corrob", Contradicts: "contra", Extends: "extend" };

export function GapClient({ data }: { data: GapData }) {
  const [tab, setTab] = useState<"proficiency" | "perception">("proficiency");
  // Shared employee-profile drill (opens on top of any other drill).
  const [profile, setProfile] = useState<EmployeeProfile | null>(null);
  const [loadingProfile, setLoadingProfile] = useState(false);

  async function openProfile(employeeId: string) {
    setLoadingProfile(true);
    try {
      const res = await fetch(`/api/gaps/employee?employeeId=${employeeId}`);
      const d = await res.json();
      if (res.ok) setProfile(d.profile);
    } finally { setLoadingProfile(false); }
  }

  return (
    <>
      <div className="ph">
        <div><h1 className="serif">Gap Analysis</h1><p>Two gaps from the same data: the <b>proficiency gap</b> (required − current) drives training needs; the <b>perception gap</b> (self − manager) is a data-quality and self-awareness signal — not a training need, and never part of the ranking. Everything is clickable — matrix cells, gap rows and people all drill down.</p></div>
      </div>
      <div className="tabs">
        <button className={tab === "proficiency" ? "on" : ""} onClick={() => setTab("proficiency")}>Proficiency gap</button>
        <button className={tab === "perception" ? "on" : ""} onClick={() => setTab("perception")}>Perception gap</button>
      </div>
      {tab === "proficiency" ? <Proficiency data={data} onEmployee={openProfile} /> : <Perception data={data} />}

      {loadingProfile && <div className="scrim" style={{ display: "grid", placeItems: "center" }}><div className="card" style={{ pointerEvents: "none" }}>Loading profile…</div></div>}
      {profile && <ProfileDrill profile={profile} scale={data.scale} onClose={() => setProfile(null)} />}
    </>
  );
}

function Proficiency({ data, onEmployee }: { data: GapData; onEmployee: (id: string) => void }) {
  const [view, setView] = useState<"skill" | "competency">("skill");
  const [dept, setDept] = useState("All");
  const [crit, setCrit] = useState("All");
  const [matrixMode, setMatrixMode] = useState<"required" | "gap">("gap");
  const [drillItem, setDrillItem] = useState<string | null>(null); // `${itemType}:${itemKey}`
  const [cell, setCell] = useState<{ role: string; itemKey: string; itemType: "skill" | "competency"; itemName: string } | null>(null);
  // Focus-group verdict filter (set by the clickable chips in the triangulation panel). Skills only.
  const [triFilter, setTriFilterRaw] = useState<string | null>(null);
  const setTriFilter = (dir: string) => { const next = triFilter === dir ? null : dir; setTriFilterRaw(next); if (next) setView("skill"); };
  const switchView = (v: "skill" | "competency") => { setView(v); if (v === "competency") setTriFilterRaw(null); };

  const baseMatrix = view === "skill" ? data.matrixSkills : data.matrixComps;
  // Narrow the matrix: columns to roles in the chosen department, rows to the chosen criticality.
  const matrix = useMemo(() => {
    const roles = dept === "All" ? baseMatrix.roles : baseMatrix.roles.filter((r) => (data.roleDepts[r] || []).includes(dept));
    const critByKey = new Map(data.items.filter((i) => i.itemType === view).map((i) => [i.itemKey, i.criticality]));
    const items = baseMatrix.items.filter((it) => (crit === "All" || critByKey.get(it.key) === crit) && roles.some((r) => baseMatrix.cells[`${r}|${it.key}`]?.required != null));
    return { roles, items, cells: baseMatrix.cells };
  }, [baseMatrix, data, view, dept, crit]);

  const rows = useMemo(() => data.items.filter((i) => i.itemType === view)
    .filter((i) => crit === "All" || i.criticality === crit)
    .filter((i) => dept === "All" || (data.itemDepts[`${i.itemType}:${i.itemKey}`] || []).includes(dept))
    .filter((i) => !triFilter || i.triangulation === triFilter), [data, view, crit, dept, triFilter]);

  const drillData = drillItem ? data.items.find((i) => `${i.itemType}:${i.itemKey}` === drillItem) : null;

  return (
    <>
      <div className="anchornote"><div><b>Proficiency gap = required − current</b>, current anchored on the manager rating (self as low-confidence fallback). Click a <b>matrix cell</b> for the role-by-item detail, a <b>gap row</b> for the people behind it, or a <b>person</b> for their full profile.</div></div>
      <div className="filters">
        <div className="toggle"><button className={view === "skill" ? "on" : ""} onClick={() => switchView("skill")}>Skills</button><button className={view === "competency" ? "on" : ""} onClick={() => switchView("competency")}>Competencies</button></div>
        <div className="sel"><label>Department</label><select value={dept} onChange={(e) => setDept(e.target.value)}><option>All</option>{data.departments.map((d) => <option key={d}>{d}</option>)}</select></div>
        <div className="sel"><label>Criticality</label><select value={crit} onChange={(e) => setCrit(e.target.value)}><option>All</option>{["C1", "C2", "C3", "C4"].map((c) => <option key={c}>{c}</option>)}</select></div>
        <div className="sel"><label>Look up an employee</label><select value="" onChange={(e) => e.target.value && onEmployee(e.target.value)}><option value="">Look up an employee…</option>{data.employees.map((em) => <option key={em.id} value={em.id}>{em.name} · {em.dept}</option>)}</select></div>
        <div className="toggle" style={{ marginLeft: "auto" }}><button className={matrixMode === "required" ? "on" : ""} onClick={() => setMatrixMode("required")}>Required</button><button className={matrixMode === "gap" ? "on" : ""} onClick={() => setMatrixMode("gap")}>Gap</button></div>
      </div>

      {matrix.roles.length > 0 && matrix.items.length > 0 && (
        <div className="card pad0" style={{ marginBottom: 16, overflow: "hidden" }}>
          <div style={{ padding: "14px 20px 6px" }}><h3>{view === "skill" ? "Role × skill" : "Role × competency"} matrix</h3><p style={{ color: "var(--muted)", fontSize: 12, margin: "2px 0 0" }}>{matrixMode === "required" ? "Required level per role (framework)." : "Gap per role (required − current)."} Click a filled cell for its detail. Blank = not required by that role.</p></div>
          <div className="matrix-wrap" style={{ padding: "8px 20px 16px", overflowX: "auto" }}>
            <table className="smatrix">
              <thead><tr><th className="rl">{view === "skill" ? "Skill" : "Competency"}</th>{matrix.roles.map((r) => <th key={r}>{r}</th>)}</tr></thead>
              <tbody>
                {matrix.items.map((it) => (
                  <tr key={it.key}>
                    <td className="rl">{it.name}</td>
                    {matrix.roles.map((role) => {
                      const c = matrix.cells[`${role}|${it.key}`];
                      if (!c || c.required == null) return <td key={role} className="hc"><div style={{ background: "#f4f6f3", color: "var(--muted-2)" }}>·</div></td>;
                      const open = () => setCell({ role, itemKey: it.key, itemType: view, itemName: it.name });
                      if (matrixMode === "required") return <td key={role} className="hc"><div style={{ background: reqColor[c.required - 1] || reqColor[4], cursor: "pointer" }} onClick={open}>{c.required}</div></td>;
                      const g = c.gap ?? 0;
                      return <td key={role} className="hc"><div style={{ background: c.gap == null ? "#e6ebe7" : heatColor(g), color: c.gap == null ? "var(--muted-2)" : "#fff", cursor: "pointer" }} onClick={open}>{c.gap == null ? "–" : g.toFixed(1)}</div></td>;
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {data.themes.length > 0 && <TriPanel themes={data.themes} active={triFilter} onPick={setTriFilter} />}
      {triFilter && <TriBanner dir={triFilter} count={rows.length} extendNames={data.themes.filter((t) => t.direction === "Extends").map((t) => t.name)} onClear={() => setTriFilter(triFilter)} />}

      <div className="card pad0">
        <div style={{ padding: "14px 20px", borderBottom: "1px solid var(--line)", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <div style={{ fontSize: 12.5, color: "var(--muted)" }}><b style={{ color: "var(--ink)" }}>{rows.length}</b> {view === "skill" ? "skill" : "competency"} gaps{triFilter && <> · <span className={`tag ${DIRCLS[triFilter]}`}>{triFilter}</span></>}</div>
          <div style={{ fontSize: 12, color: "var(--muted)" }}>Click a row to see the people behind the gap</div>
        </div>
        <table>
          <thead><tr><th>{view === "skill" ? "Skill" : "Competency"}</th><th>Domain</th><th>Required</th><th>Current</th><th>Gap</th><th>Coverage</th><th>Affected</th><th>Criticality</th></tr></thead>
          <tbody>
            {rows.length === 0 ? <tr><td colSpan={8} style={{ textAlign: "center", color: "var(--muted)", padding: 28 }}>{triFilter === "Extends" ? "Extends findings are net-new needs — they are not measured as gaps this cycle." : "No gaps match these filters."}</td></tr> :
              rows.map((r) => (
                <tr key={r.itemKey} className="clickrow" onClick={() => setDrillItem(`${r.itemType}:${r.itemKey}`)}>
                  <td style={{ fontWeight: 600 }}>{r.name}{r.triangulation && <><br /><span className={`tag ${DIRCLS[r.triangulation]}`} style={{ marginTop: 3 }}>{r.triangulation}</span></>}</td>
                  <td>{r.domain ? <span className="pill">{r.domain}</span> : <span style={{ color: "var(--muted-2)" }}>—</span>}</td>
                  <td>{r.avgRequired.toFixed(1)}</td><td>{r.avgCurrent.toFixed(1)}</td>
                  <td className="gapnum" style={{ color: heatColor(r.gap) }}>{r.gap}</td>
                  <td><CoverageBar cov={r.coverage} /></td>
                  <td>{r.headcount}</td>
                  <td><span className="crit" style={r.criticality !== "C1" ? { background: "#eef1ee", borderColor: "#dde3de", color: "#5c6b64" } : {}}>{r.criticality}</span></td>
                </tr>
              ))}
          </tbody>
        </table>
      </div>

      {/* Matrix cell → role-by-item detail */}
      {cell && (() => {
        const c = matrix.cells[`${cell.role}|${cell.itemKey}`];
        const item = data.items.find((i) => i.itemType === cell.itemType && i.itemKey === cell.itemKey);
        const inRole = (data.drill[`${cell.itemType}:${cell.itemKey}`] || []).filter((e) => e.role === cell.role);
        const req = c?.required ?? 0;
        return (
          <>
            <div className="scrim" onClick={() => setCell(null)} />
            <div className="drill">
              <div className="dh"><div><div style={{ fontSize: 11, color: "var(--brass)", fontWeight: 700 }}>{cell.itemType === "competency" ? "COMPETENCY" : "SKILL"} × ROLE</div><h3>{cell.itemName}</h3><div style={{ fontSize: 12.5, color: "var(--muted)", marginTop: 2 }}>{cell.role}{item?.domain ? ` · ${item.domain}` : ""} · criticality {item?.criticality ?? "—"}</div></div><button className="xbtn" onClick={() => setCell(null)}>×</button></div>
              <div className="db">
                <div className="grid" style={{ gridTemplateColumns: "1fr 1fr 1fr", gap: 10, marginBottom: 16 }}>
                  <div className="kpi" style={{ padding: "12px 14px" }}><div className="lab">Required</div><div className="val" style={{ fontSize: 18 }}>{req}<small> {levelName(data.scale, req)} (L{req})</small></div></div>
                  <div className="kpi" style={{ padding: "12px 14px" }}><div className="lab">Current (avg)</div><div className="val" style={{ fontSize: 18 }}>{(req - (c?.gap ?? 0)).toFixed(1)}</div></div>
                  <div className="kpi" style={{ padding: "12px 14px" }}><div className="lab">Gap</div><div className="val" style={{ fontSize: 18, color: heatColor(c?.gap ?? 0) }}>{(c?.gap ?? 0).toFixed(1)}</div></div>
                </div>
                <h4 style={{ fontFamily: "var(--font-display)", fontSize: 15, margin: "6px 0 8px" }}>Level descriptors</h4>
                <div className="card pad0" style={{ border: "1px solid var(--line)", marginBottom: 16 }}><table><tbody>
                  {data.scale.map((s) => <tr key={s.level} style={s.level === req ? { background: "var(--pine-050)" } : undefined}><td style={{ width: 130, fontWeight: 600 }}>{s.name} (L{s.level}){s.level === req && <span className="customtag">required</span>}</td><td style={{ color: "#33403a", fontSize: 12.5 }}>{s.descriptor}</td></tr>)}
                </tbody></table></div>
                <h4 style={{ fontFamily: "var(--font-display)", fontSize: 15, margin: "6px 0 8px" }}>{cell.role}s in scope <span style={{ fontWeight: 400, color: "var(--muted)", fontSize: 12 }}>({inRole.length})</span></h4>
                <div className="card pad0" style={{ border: "1px solid var(--line)" }}><table>
                  <thead><tr><th>Name</th><th>Dept</th><th>Current</th><th>Gap</th></tr></thead>
                  <tbody>{inRole.length ? inRole.sort((a, b) => b.gap - a.gap).map((e) => (
                    <tr key={e.employeeId} className="clickrow" onClick={() => { setCell(null); onEmployee(e.employeeId); }}><td style={{ fontWeight: 600 }}>{e.name}</td><td><span className="pill">{e.dept}</span></td><td>{e.current}</td><td className="gapnum" style={{ color: heatColor(e.gap) }}>{e.gap.toFixed(1)}</td></tr>
                  )) : <tr><td colSpan={4} style={{ textAlign: "center", color: "var(--muted)", padding: 16 }}>No rated employees in this role.</td></tr>}</tbody>
                </table></div>
                <div style={{ fontSize: 11.5, color: "var(--muted-2)", marginTop: 10 }}>Required level is from the framework; current is the manager-anchored rating. Click a person for their full gap profile.</div>
              </div>
            </div>
          </>
        );
      })()}

      {/* Gap row → employees behind the gap */}
      {drillData && (
        <>
          <div className="scrim" onClick={() => setDrillItem(null)} />
          <div className="drill">
            <div className="dh"><div><div style={{ fontSize: 11, color: "var(--brass)", fontWeight: 700 }}>{drillData.itemType === "competency" ? "COMPETENCY GAP" : "SKILL GAP"}</div><h3>{drillData.name}</h3><div style={{ fontSize: 12.5, color: "var(--muted)", marginTop: 2 }}>Required {drillData.avgRequired.toFixed(1)} · {drillData.headcount} affected · {drillData.coverage}% coverage</div></div><button className="xbtn" onClick={() => setDrillItem(null)}>×</button></div>
            <div className="db">
              {drillData.theme && drillData.theme.direction && (
                <div style={{ background: drillData.theme.direction === "Contradicts" ? "#f7e4de" : drillData.theme.direction === "Extends" ? "var(--brass-050)" : "#e3efe8", border: "1px solid var(--line)", borderRadius: 10, padding: "12px 14px", marginBottom: 16 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 4 }}><span className={`tag ${DIRCLS[drillData.theme.direction]}`}>Focus groups: {drillData.theme.direction}</span><span style={{ fontSize: 11.5, fontWeight: 700 }}>root cause: {drillData.theme.rootCause}</span></div>
                  <div style={{ fontSize: 12.5, color: "#33403a" }}>{drillData.theme.name}. {drillData.theme.direction === "Contradicts" ? "Held for review before it drives spend — the floor suggests this is not (only) a skills gap." : drillData.theme.direction === "Extends" ? "Surfaced beyond the survey; routed to framework." : "The focus groups corroborate this gap, raising confidence."}</div>
                </div>
              )}
              <div className="provbox"><b>How current was derived.</b> From the survey: the gap uses the manager rating as the anchor (self is a low-confidence fallback and drives the perception gap).</div>
              <div style={{ fontSize: 12, color: "var(--muted)", margin: "8px 0" }}>Click a name to see that person&apos;s full gap profile.</div>
              <div className="card pad0" style={{ border: "1px solid var(--line)" }}><table>
                <thead><tr><th>Employee</th><th>Dept</th><th>Role</th><th>Self</th><th>Mgr</th><th>Gap</th></tr></thead>
                <tbody>{(data.drill[drillItem!] || []).sort((a, b) => b.gap - a.gap).map((e) => (
                  <tr key={e.employeeId} className="clickrow" onClick={() => { setDrillItem(null); onEmployee(e.employeeId); }}><td style={{ fontWeight: 600 }}>{e.name}</td><td><span className="pill">{e.dept}</span></td><td style={{ color: "var(--muted)", fontSize: 12 }}>{e.role}</td><td>{e.self ?? "—"}</td><td>{e.manager ?? "—"}</td><td className="gapnum" style={{ color: heatColor(e.gap) }}>{e.gap.toFixed(1)}</td></tr>
                ))}</tbody>
              </table></div>
            </div>
          </div>
        </>
      )}
    </>
  );
}

export function ProfileDrill({ profile, scale, onClose }: { profile: EmployeeProfile; scale: GapData["scale"]; onClose: () => void }) {
  const initials = profile.name.split(/\s+/).map((w) => w[0]).join("").replace(".", "").slice(0, 2).toUpperCase();
  const row = (x: EmployeeProfile["skills"][number]) => (
    <tr key={x.name}>
      <td style={{ fontWeight: 600 }}>{x.name}</td><td>{x.required}</td><td>{x.self ?? "—"}</td><td>{x.manager ?? "—"}</td>
      <td className="gapnum" style={{ color: heatColor(x.gap) }}>{x.current == null ? "—" : x.gap.toFixed(1)}</td>
      <td style={{ color: x.perception != null && Math.abs(x.perception) >= 1 ? (x.perception > 0 ? "var(--g-hi)" : "#2c5b8f") : "var(--muted)" }}>{x.perception == null ? "—" : (x.perception > 0 ? "+" : "") + x.perception}</td>
    </tr>
  );
  void scale;
  return (
    <>
      <div className="scrim" onClick={onClose} style={{ zIndex: 60 }} />
      <div className="drill" style={{ zIndex: 61 }}>
        <div className="dh"><div className="ava" style={{ width: 44, height: 44 }}>{initials}</div><div><div style={{ fontSize: 11, color: "var(--brass)", fontWeight: 700 }}>INDIVIDUAL GAP PROFILE</div><h3>{profile.name}</h3><div style={{ fontSize: 12.5, color: "var(--muted)", marginTop: 2 }}>{profile.role} · {profile.department} · {profile.level}{profile.managerName ? ` · reports to ${profile.managerName}` : " · no manager (top of line)"}</div></div><button className="xbtn" onClick={onClose}>×</button></div>
        <div className="db">
          <div className="grid" style={{ gridTemplateColumns: "1fr 1fr 1fr", gap: 12, marginBottom: 16 }}>
            <div className="kpi"><div className="lab">Avg skill gap</div><div className="val" style={{ fontSize: 24 }}>{profile.avgSkillGap}</div></div>
            <div className="kpi"><div className="lab">Avg competency gap</div><div className="val" style={{ fontSize: 24 }}>{profile.avgCompGap}</div></div>
            <div className="kpi"><div className="lab">Biggest gap</div><div className="val" style={{ fontSize: 15 }}>{profile.biggest?.name ?? "—"}<small> {profile.biggest ? profile.biggest.gap.toFixed(1) : ""}</small></div></div>
          </div>
          <div className="provbox"><b>Current</b> is the manager rating (self as fallback); <b>Δ perception</b> is self minus manager (over/under-confidence).</div>
          <h4 style={{ fontFamily: "var(--font-display)", fontSize: 15, margin: "6px 0 8px" }}>Skills ({profile.skills.length})</h4>
          <div className="card pad0" style={{ border: "1px solid var(--line)", marginBottom: 16 }}><table><thead><tr><th>Skill</th><th>Req</th><th>Self</th><th>Mgr</th><th>Gap</th><th>Δ perc.</th></tr></thead><tbody>{profile.skills.map(row)}</tbody></table></div>
          {profile.competencies.length > 0 && <>
            <h4 style={{ fontFamily: "var(--font-display)", fontSize: 15, margin: "6px 0 8px" }}>Competencies ({profile.competencies.length})</h4>
            <div className="card pad0" style={{ border: "1px solid var(--line)" }}><table><thead><tr><th>Competency</th><th>Req</th><th>Self</th><th>Mgr</th><th>Gap</th><th>Δ perc.</th></tr></thead><tbody>{profile.competencies.map(row)}</tbody></table></div>
          </>}
          <div style={{ marginTop: 16, display: "flex", justifyContent: "flex-end" }}><Link href="/idp" className="btn" style={{ textDecoration: "none" }}>View development plans ›</Link></div>
        </div>
      </div>
    </>
  );
}

function Perception({ data }: { data: GapData }) {
  const d = data.perceptionDist;
  return (
    <>
      <div className="card" style={{ marginBottom: 16, background: "var(--pine-050)", borderColor: "#cfe0d6" }}>
        <h3 style={{ marginBottom: 6 }}>What the perception gap is</h3>
        <p style={{ fontSize: 13, color: "#2c4a40", margin: 0 }}>Perception gap = <b>self rating − manager rating</b> for the same person and item. It is a <b>data-quality and self-awareness signal</b>, not a training need, and it never enters the gap-importance ranking. It does <b>not</b> add a training need — it tells you whether employee and manager <b>agree</b> on the current level, which is how much you can trust the proficiency gap. Rating yourself above your manager (over-confident) often means the real gap is <b>bigger</b> than you think; rating below (under-confident) may mean confidence or exposure is needed more than training.</p>
      </div>
      <div className="grid" data-cols style={{ gridTemplateColumns: "repeat(3,1fr)", marginBottom: 18 }}>
        <div className="dirbucket"><div className="big" style={{ color: "var(--g-ok)" }}>{d.aligned}%</div><div className="lab" style={{ color: "var(--g-ok)" }}>Aligned</div><div className="ds">Self and manager agree. The proficiency gap here is trustworthy.</div></div>
        <div className="dirbucket"><div className="big" style={{ color: "var(--g-hi)" }}>{d.over}%</div><div className="lab" style={{ color: "var(--g-hi)" }}>Over-confident</div><div className="ds">Self rates above manager. Real gap may be larger than the employee thinks.</div></div>
        <div className="dirbucket"><div className="big" style={{ color: "#2c5b8f" }}>{d.under}%</div><div className="lab" style={{ color: "#2c5b8f" }}>Under-confident</div><div className="ds">Self rates below manager. May need confidence or exposure, not training.</div></div>
      </div>
      {data.perception.length === 0 ? <div className="emptybox">No paired self + manager ratings yet.</div> : (
        <div className="card pad0">
          <div style={{ padding: "14px 20px", borderBottom: "1px solid var(--line)", fontSize: 12.5, color: "var(--muted)" }}>Largest self-vs-manager divergences by item. A finding, not a need.</div>
          <table>
            <thead><tr><th>Item</th><th>Avg self</th><th>Avg manager</th><th>Delta</th><th>Over-confident</th><th>Under</th><th>Aligned</th></tr></thead>
            <tbody>
              {data.perception.map((r) => (
                <tr key={r.itemKey}>
                  <td style={{ fontWeight: 600 }}>{r.name}</td><td>{r.avgSelf.toFixed(1)}</td><td>{r.avgManager.toFixed(1)}</td>
                  <td style={{ fontWeight: 700, color: r.delta > 0 ? "var(--g-hi)" : r.delta < 0 ? "var(--pine)" : "var(--muted)" }}>{r.delta > 0 ? "+" : ""}{r.delta.toFixed(1)}</td>
                  <td>{r.over}</td><td>{r.under}</td><td>{r.aligned}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

const TRI_LABEL: Record<string, string> = { Corroborates: "corroborate", Contradicts: "contradict", Extends: "extend" };

function TriPanel({ themes, active, onPick }: { themes: GapData["themes"]; active: string | null; onPick: (dir: string) => void }) {
  const count = (d: string) => themes.filter((t) => t.direction === d).length;
  return (
    <div className="card" style={{ marginBottom: 16, borderLeft: "3px solid var(--brass)" }}>
      <div className="cardhead"><h3>Focus groups say <span style={{ fontWeight: 400, color: "var(--muted)", fontSize: 12.5 }}>— the third input, triangulated against these gaps</span></h3>
        <div style={{ display: "flex", gap: 6 }}>{["Corroborates", "Contradicts", "Extends"].map((d) => {
          const on = active === d;
          return <span key={d} className={`tag ${DIRCLS[d]}`} onClick={() => onPick(d)} title={`Filter the gaps table to ${TRI_LABEL[d]} gaps`} style={{ cursor: "pointer", userSelect: "none", ...(on ? { outline: "2px solid var(--ink)", outlineOffset: 1, fontWeight: 800 } : {}) }}>{count(d)} {TRI_LABEL[d]}{on ? " ✕" : ""}</span>;
        })}</div>
      </div>
      <div style={{ fontSize: 11, color: "var(--muted-2)", margin: "-4px 0 10px" }}>Click a verdict to filter the gaps table to the skills carrying it{active ? <> — <b>showing {active}</b>. <span style={{ cursor: "pointer", textDecoration: "underline" }} onClick={() => onPick(active)}>Clear</span></> : "."}</div>
      <div style={{ display: "grid", gap: 7 }}>
        {themes.map((t, i) => (
          <div key={i} style={{ display: "flex", alignItems: "center", gap: 10, fontSize: 12.5, cursor: "pointer" }} onClick={() => onPick(t.direction)}>
            <span className={`tag ${DIRCLS[t.direction]}`} style={{ flex: "0 0 auto" }}>{t.direction}</span>
            <span style={{ fontWeight: 600 }}>{t.item ?? t.name}</span>
            {t.item && <span style={{ color: "var(--muted)" }}>{t.name}</span>}
            <span className="rootcause" style={{ marginLeft: "auto" }}>root cause: {t.rootCause}</span>
          </div>
        ))}
      </div>
      <div style={{ fontSize: 11.5, color: "var(--muted-2)", marginTop: 10 }}>Corroborated gaps gain confidence; <b style={{ color: "var(--g-hi)" }}>contradicted</b> ones are held for review before spend; extended ones are net-new, routed to framework. Matched gaps are tagged in the table below.</div>
    </div>
  );
}

function TriBanner({ dir, count, extendNames, onClear }: { dir: string; count: number; extendNames: string[]; onClear: () => void }) {
  const isExt = dir === "Extends";
  const bg = dir === "Contradicts" ? "#f7e4de" : isExt ? "var(--brass-050)" : "#e3efe8";
  const bd = dir === "Contradicts" ? "#e8b7a6" : isExt ? "#e8d6ad" : "#bfe0cd";
  return (
    <div className="card" style={{ marginBottom: 12, background: bg, borderColor: bd, display: "flex", alignItems: "center", gap: 12, padding: "12px 16px" }}>
      <span className={`tag ${DIRCLS[dir]}`} style={{ flex: "0 0 auto" }}>Focus groups: {dir}</span>
      <div style={{ fontSize: 12.5, color: "#33403a" }}>
        {isExt
          ? <><b>Extends findings are net-new needs</b> — surfaced only in focus groups, not measured as gaps this cycle, so they don&apos;t appear below. They&apos;re routed to framework review{extendNames.length ? <>: <b>{extendNames.join(", ")}</b></> : ""}.</>
          : dir === "Corroborates"
            ? <>Showing the <b>{count}</b> gap{count === 1 ? "" : "s"} the focus groups <b>confirmed</b> — higher confidence these are real training needs.</>
            : <>Showing the <b>{count}</b> gap{count === 1 ? "" : "s"} the focus groups <b>contradicted</b> — held for review before spend, as the root cause looks like process or tooling, not skills.</>}
      </div>
      <button className="btn ghost" style={{ marginLeft: "auto", padding: "6px 12px", whiteSpace: "nowrap" }} onClick={onClear}>Clear filter ✕</button>
    </div>
  );
}

function CoverageBar({ cov }: { cov: number }) {
  const col = cov >= 75 ? "var(--g-ok)" : cov >= 60 ? "var(--g-mod)" : "var(--g-hi)";
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 6, whiteSpace: "nowrap", fontSize: 12 }}>
      <span style={{ display: "inline-block", width: 40, height: 6, borderRadius: 4, background: "#eef1ee", overflow: "hidden" }}><i style={{ display: "block", width: `${cov}%`, height: "100%", background: col }} /></span>
      {cov}%{cov < 60 && <span className="lowconf">low</span>}
    </span>
  );
}

function levelName(scale: GapData["scale"], level: number): string {
  return scale.find((s) => s.level === level)?.name ?? "";
}

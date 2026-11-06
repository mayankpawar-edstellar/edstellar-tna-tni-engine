"use client";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { AnchorNote, GapValue, GapLegend } from "@/components/common/GapUi";
import { gapBand, REQUIRED_SHADES } from "@/lib/rules";
import type { DashboardData } from "@/lib/analysis/dashboard";

type Mode = "required" | "gap";
interface MatrixState { mode: Mode; role: string; dept: string; level: string }
interface SavedView { id: string; name: string; stateJson: string }
const DEFAULT_STATE: MatrixState = { mode: "required", role: "All", dept: "All", level: "All" };
const BEFORE_TRAINER = "before trainer availability";

const critStyle = (c: string): React.CSSProperties => (c !== "C1" ? { background: "#eef1ee", borderColor: "#dde3de", color: "#5c6b64" } : {});
const fmtDay = (s: string) => new Date(s + "T00:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
const avg = (a: number[]) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0);

/** A KPI card that links to its source screen. */
function Kpi({ href, label, value, sub }: { href: string; label: string; value: React.ReactNode; sub?: string }) {
  return (
    <Link href={href} className="kpi" style={{ textDecoration: "none", color: "inherit", display: "block" }} title="Open the source screen">
      <div className="lab">{label} ›</div><div className="val">{value}</div>
      {sub && <div style={{ fontSize: 11.5, color: "var(--muted-2)", marginTop: 5 }}>{sub}</div>}
    </Link>
  );
}
function CardHead({ title, href, link, extra }: { title: string; href: string; link: string; extra?: React.ReactNode }) {
  return <div className="cardhead"><h3>{title}</h3><span style={{ display: "flex", gap: 8, alignItems: "center" }}>{extra}<Link href={href} style={{ fontSize: 12, color: "var(--pine)", fontWeight: 600 }}>{link} ›</Link></span></div>;
}
function Bars({ rows, max = 12 }: { rows: { k: string; n: number }[]; max?: number }) {
  const top = Math.max(1, ...rows.map((r) => r.n));
  return (
    <div className="hbars">
      {rows.slice(0, max).map((r) => <div className="hbar-row" key={r.k}><span className="hbar-lab" title={r.k} style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{r.k}</span><div className="hbar-track"><i style={{ width: `${(r.n / top) * 100}%`, background: "var(--pine)" }} /></div><span className="hbar-val">{r.n}</span></div>)}
      {rows.length > max && <div style={{ fontSize: 11.5, color: "var(--muted)" }}>+{rows.length - max} more</div>}
      {rows.length === 0 && <div style={{ fontSize: 12.5, color: "var(--muted)" }}>No employees yet.</div>}
    </div>
  );
}
/** Gap bars on a fixed 0–3 axis, coloured by the shared heat band. */
function GapBars({ rows }: { rows: { k: string; gap: number }[] }) {
  if (!rows.length) return <div style={{ fontSize: 12.5, color: "var(--muted)" }}>No gaps measured yet.</div>;
  return (
    <div className="hbars">
      {rows.map((r) => <div className="hbar-row" key={r.k}><span className="hbar-lab" title={r.k} style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{r.k}</span><div className="hbar-track"><i style={{ width: `${Math.min(100, (r.gap / 3) * 100)}%`, background: gapBand(r.gap).color }} /></div><span className="hbar-val"><GapValue gap={r.gap} /></span></div>)}
      <div style={{ display: "grid", gridTemplateColumns: "132px 1fr 34px", gap: 12, fontSize: 10.5, color: "var(--muted-2)" }}><span /><span style={{ display: "flex", justifyContent: "space-between" }}><span>0</span><span>1</span><span>2</span><span>3</span></span><span /></div>
    </div>
  );
}

export function DashboardClient({ data }: { data: DashboardData }) {
  const [tab, setTab] = useState<"framework" | "highlights">("framework");
  return (
    <>
      <div className="tabs">
        <button className={tab === "framework" ? "on" : ""} onClick={() => setTab("framework")}>Framework &amp; workforce</button>
        <button className={tab === "highlights" ? "on" : ""} onClick={() => setTab("highlights")}>Cycle highlights</button>
      </div>
      {tab === "framework" ? <FrameworkTab data={data} /> : <HighlightsTab data={data} />}
    </>
  );
}

// ------------------------------------------------------------------------- Framework & workforce
function FrameworkTab({ data }: { data: DashboardData }) {
  const f = data.framework;
  const skillsAdded = f.added.filter((a) => a.kind === "Skill").length;
  const skillsRetired = f.retired.filter((a) => a.kind === "Skill").length;
  return (
    <>
      <div className="grid" data-cols style={{ gridTemplateColumns: "repeat(6,1fr)", marginBottom: 16 }}>
        <Kpi href="/framework" label="Job roles" value={f.roles} sub={`${data.headcount.total} active employees`} />
        <Kpi href="/framework" label="Skills" value={f.skills} sub={`${f.domains} domain${f.domains === 1 ? "" : "s"}`} />
        <Kpi href="/framework" label="Competencies" value={f.competencies} sub={`Framework ${f.version}${f.locked ? " · locked" : " · draft"}`} />
        <Kpi href="/gaps?crit=C1" label="C1 skills" value={f.c1Skills} sub={`${f.c1Competencies} C1 competenc${f.c1Competencies === 1 ? "y" : "ies"}`} />
        <Kpi href="/framework" label="Skills added this cycle" value={skillsAdded} sub={`${f.added.length - skillsAdded} competenc${f.added.length - skillsAdded === 1 ? "y" : "ies"} added`} />
        <Kpi href="/framework" label="Skills retired this cycle" value={skillsRetired} sub={`${f.retired.length - skillsRetired} competenc${f.retired.length - skillsRetired === 1 ? "y" : "ies"} retired`} />
      </div>

      <div className="grid" data-cols style={{ gridTemplateColumns: "repeat(3,1fr)", alignItems: "start", marginBottom: 16 }}>
        <div className="card"><CardHead title="Headcount by department" href="/import" link="Data import" /><Bars rows={data.headcount.byDept} /></div>
        <div className="card"><CardHead title="Headcount by level" href="/import" link="Data import" /><Bars rows={data.headcount.byLevel} /></div>
        <div className="card"><CardHead title="Headcount by role" href="/import" link="Data import" /><Bars rows={data.headcount.byRole} /></div>
      </div>

      <div className="grid" data-cols style={{ gridTemplateColumns: "1fr 1fr 1fr", alignItems: "start", marginBottom: 16 }}>
        <div className="card">
          <CardHead title="Critical (C1) skills" href="/framework" link="Framework" />
          {f.c1List.length === 0 ? <p style={{ color: "var(--muted)", fontSize: 13 }}>No C1 skills in the framework.</p> : (
            <table><thead><tr><th>Skill</th><th>Domain</th><th>Required</th></tr></thead>
              <tbody>{f.c1List.map((s) => <tr key={s.name}><td style={{ fontWeight: 600 }}>{s.name}</td><td style={{ color: "var(--muted)" }}>{s.domain ?? "—"}</td><td>{s.required != null ? `L${s.required}` : "—"}</td></tr>)}</tbody></table>
          )}
        </div>
        <div className="card">
          <CardHead title="Competencies by criticality" href="/framework" link="Framework" />
          {f.compsByCrit.length === 0 ? <p style={{ color: "var(--muted)", fontSize: 13 }}>No competencies yet.</p> : f.compsByCrit.map((g) => (
            <div key={g.crit} style={{ marginBottom: 10 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 5 }}><span className="crit" style={critStyle(g.crit)}>{g.crit}</span><span style={{ fontSize: 11.5, color: "var(--muted)" }}>{g.items.length}</span></div>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 5 }}>{g.items.map((c) => <span key={c.name} className="pill">{c.name}{c.manual && <b style={{ marginLeft: 5, color: "var(--brass)" }}>manual</b>}</span>)}</div>
            </div>
          ))}
        </div>
        <div className="card">
          <CardHead title="Framework changes this cycle" href="/framework" link="Framework" />
          <div style={{ fontSize: 11, fontWeight: 700, color: "var(--muted)", margin: "0 0 4px" }}>ADDED ({f.added.length})</div>
          {f.added.length === 0 ? <div style={{ fontSize: 12.5, color: "var(--muted-2)", marginBottom: 8 }}>Nothing added.</div> : f.added.map((a) => (
            <div key={a.kind + a.name} style={{ fontSize: 12.5, padding: "4px 0", borderBottom: "1px solid var(--line-2)" }}><b>{a.name}</b> <span style={{ color: "var(--muted)" }}>· {a.kind}{a.version ? ` · ${a.version}` : ""}</span>{a.manual && <span className="chip brass" style={{ marginLeft: 6 }}>manual</span>}</div>
          ))}
          <div style={{ fontSize: 11, fontWeight: 700, color: "var(--muted)", margin: "10px 0 4px" }}>RETIRED ({f.retired.length})</div>
          {f.retired.length === 0 ? <div style={{ fontSize: 12.5, color: "var(--muted-2)" }}>Nothing retired.</div> : f.retired.map((r) => (
            <div key={r.kind + r.name} style={{ fontSize: 12.5, padding: "4px 0", borderBottom: "1px solid var(--line-2)" }}><b>{r.name}</b> <span style={{ color: "var(--muted)" }}>· {r.kind}</span><div style={{ fontSize: 11.5, color: "var(--muted)" }}>Reason: {r.reason || "—"}{r.by ? ` · ${r.by}` : ""}{r.at ? ` · ${r.at}` : ""}</div></div>
          ))}
        </div>
      </div>

      <RoleSkillMatrix data={data} />

      <div className="grid" data-cols style={{ gridTemplateColumns: "1fr 1fr", alignItems: "start" }}>
        <div className="card"><CardHead title="Gap by domain" href="/gaps" link="Gap analysis" extra={<AnchorNote anchor={data.anchor} />} /><GapBars rows={data.domainGap.map((d) => ({ k: d.domain, gap: d.gap }))} /></div>
        <div className="card"><CardHead title="Gap by competency" href="/gaps" link="Gap analysis" extra={<AnchorNote anchor={data.anchor} />} /><GapBars rows={data.compGap.map((c) => ({ k: c.name, gap: c.gap }))} /></div>
      </div>
    </>
  );
}

function RoleSkillMatrix({ data }: { data: DashboardData }) {
  const mx = data.matrix;
  const [st, setSt] = useState<MatrixState>(DEFAULT_STATE);
  const [views, setViews] = useState<SavedView[]>([]);
  const [viewsOk, setViewsOk] = useState(true);
  const [detail, setDetail] = useState<{ role: string; key: string } | null>(null);

  async function loadViews() {
    try {
      const res = await fetch("/api/saved-views?screen=dashboard");
      if (!res.ok) { setViewsOk(false); return; }
      const d = await res.json();
      setViews(Array.isArray(d) ? d : d.views ?? []);
      setViewsOk(true);
    } catch { setViewsOk(false); }
  }
  useEffect(() => { loadViews(); }, []);
  async function saveView() {
    const name = window.prompt("Name this view");
    if (!name?.trim()) return;
    const res = await fetch("/api/saved-views", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ screen: "dashboard", name: name.trim(), stateJson: JSON.stringify(st) }) });
    if (res.ok) loadViews();
  }
  async function deleteView(id: string) {
    const res = await fetch(`/api/saved-views?id=${encodeURIComponent(id)}`, { method: "DELETE" });
    if (res.ok) loadViews();
  }
  function applyView(id: string) {
    const v = views.find((x) => x.id === id);
    if (!v) return;
    try { setSt({ ...DEFAULT_STATE, ...JSON.parse(v.stateJson) }); } catch { /* ignore malformed */ }
  }

  const dIdx = st.dept === "All" ? -2 : mx.departments.indexOf(st.dept);
  const lIdx = st.level === "All" ? -2 : mx.levels.indexOf(st.level);
  const recsFor = (k: string) => (mx.records[k] ?? []).filter((r) => (dIdx === -2 || r[0] === dIdx) && (lIdx === -2 || r[1] === lIdx));

  const roles = useMemo(() => mx.roles.filter((r) => {
    if (st.role !== "All" && r.title !== st.role) return false;
    if (st.dept === "All" && st.level === "All") return true;
    // A role stays when its own department / level matches, or it has rated employees in the filter.
    const own = (st.dept === "All" || r.department === st.dept) && (st.level === "All" || r.level === st.level);
    return own || mx.items.some((it) => recsFor(`${r.title}|${it.key}`).length > 0);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [mx, st]);
  const items = mx.items.filter((it) => roles.some((r) => mx.required[`${r.title}|${it.key}`] != null));

  const cellGap = (k: string) => { const rs = recsFor(k); return rs.length ? Math.round(Math.max(0, (mx.required[k] ?? 0) - avg(rs.map((r) => r[2]))) * 10) / 10 : null; };

  return (
    <div className="card" style={{ marginBottom: 16 }}>
      <CardHead title="Role × skill matrix" href="/gaps" link="Gap analysis" extra={st.mode === "gap" ? <AnchorNote anchor={data.anchor} /> : undefined} />
      <div className="filters" style={{ marginBottom: 12 }}>
        <div className="sel"><label>Mode</label><select value={st.mode} onChange={(e) => setSt({ ...st, mode: e.target.value as Mode })}><option value="required">Required level</option><option value="gap">Average gap</option></select></div>
        <div className="sel"><label>Role</label><select value={st.role} onChange={(e) => setSt({ ...st, role: e.target.value })}><option>All</option>{mx.roles.map((r) => <option key={r.title}>{r.title}</option>)}</select></div>
        <div className="sel"><label>Department</label><select value={st.dept} onChange={(e) => setSt({ ...st, dept: e.target.value })}><option>All</option>{mx.departments.map((d) => <option key={d}>{d}</option>)}</select></div>
        <div className="sel"><label>Level</label><select value={st.level} onChange={(e) => setSt({ ...st, level: e.target.value })}><option>All</option>{mx.levels.map((l) => <option key={l}>{l}</option>)}</select></div>
        {viewsOk && (
          <div className="sel"><label>Saved views</label>
            <div style={{ display: "flex", gap: 6 }}>
              <select defaultValue="" onChange={(e) => { applyView(e.target.value); e.currentTarget.value = ""; }}><option value="" disabled>{views.length ? "Apply a view…" : "No saved views"}</option>{views.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}</select>
              <button className="btn ghost" style={{ padding: "6px 11px" }} onClick={saveView}>Save view</button>
            </div>
          </div>
        )}
      </div>
      {viewsOk && views.length > 0 && (
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: -4, marginBottom: 10 }}>
          {views.map((v) => <span key={v.id} className="memchip" style={{ cursor: "pointer" }} onClick={() => applyView(v.id)}>{v.name}<span style={{ cursor: "pointer", color: "var(--muted-2)", fontWeight: 700, marginLeft: 6 }} title="Delete view" onClick={(e) => { e.stopPropagation(); deleteView(v.id); }}>×</span></span>)}
        </div>
      )}
      {roles.length === 0 || items.length === 0 ? <div className="emptybox">No role-skill mappings match the filters.</div> : (
        <div style={{ overflowX: "auto" }}>
          <table>
            <thead><tr><th>Skill</th>{roles.map((r) => <th key={r.title} style={{ textAlign: "center", minWidth: 90 }}>{r.title}</th>)}</tr></thead>
            <tbody>
              {items.map((it) => (
                <tr key={it.key}>
                  <td><div style={{ fontWeight: 600 }}>{it.name} <span className="crit" style={{ ...critStyle(it.criticality), marginLeft: 4 }}>{it.criticality}</span></div><div style={{ fontSize: 11, color: "var(--muted)" }}>{it.domain ?? "—"}</div></td>
                  {roles.map((r) => {
                    const k = `${r.title}|${it.key}`;
                    const req = mx.required[k];
                    if (req == null) return <td key={k} style={{ textAlign: "center", color: "var(--muted-2)" }}>·</td>;
                    if (st.mode === "required") return (
                      <td key={k} style={{ textAlign: "center" }}>
                        <button onClick={() => setDetail({ role: r.title, key: it.key })} title="Open role-by-item detail" style={{ border: 0, cursor: "pointer", fontFamily: "inherit", fontWeight: 700, fontSize: 12, padding: "4px 10px", borderRadius: 5, background: REQUIRED_SHADES[Math.max(1, Math.min(4, Math.round(req)))], color: req >= 3 ? "#fff" : "var(--ink)" }}>L{req}</button>
                      </td>
                    );
                    return <td key={k} style={{ textAlign: "center" }}><GapValue gap={cellGap(k)} cell title={`${recsFor(k).length} rated`} /></td>;
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {st.mode === "gap" && <div style={{ marginTop: 10 }}><GapLegend /></div>}
      {detail && <RoleItemDetail data={data} role={detail.role} itemKey={detail.key} recs={recsFor(`${detail.role}|${detail.key}`)} onClose={() => setDetail(null)} />}
    </div>
  );
}

/** Role-by-item detail (BRD §6.8) as an inline modal opened from a Required-level cell. */
function RoleItemDetail({ data, role, itemKey, recs, onClose }: { data: DashboardData; role: string; itemKey: string; recs: [number, number, number, number, string][]; onClose: () => void }) {
  const it = data.matrix.items.find((x) => x.key === itemKey);
  const req = data.matrix.required[`${role}|${itemKey}`] ?? 0;
  const cur = recs.length ? avg(recs.map((r) => r[2])) : null;
  const gap = cur == null ? null : Math.max(0, req - cur);
  const people = [...recs].sort((a, b) => b[3] - a[3]).slice(0, 12);
  return (
    <div onClick={onClose} style={{ position: "fixed", inset: 0, background: "rgba(20,30,25,.35)", display: "grid", placeItems: "center", zIndex: 50 }}>
      <div className="card" onClick={(e) => e.stopPropagation()} style={{ width: "min(620px, 92vw)", maxHeight: "84vh", overflowY: "auto", marginBottom: 0 }}>
        <div className="cardhead"><h3>{it?.name ?? "Item"} · {role}</h3><button className="btn ghost" style={{ padding: "4px 10px" }} onClick={onClose}>Close</button></div>
        <div style={{ fontSize: 12, color: "var(--muted)", marginBottom: 10 }}>{it?.domain ?? "—"} · <span className="crit" style={critStyle(it?.criticality ?? "C2")}>{it?.criticality}</span></div>
        <div className="grid" data-cols style={{ gridTemplateColumns: "repeat(4,1fr)", marginBottom: 12 }}>
          <div className="kpi" style={{ padding: "12px 14px" }}><div className="lab">Required</div><div className="val" style={{ fontSize: 18 }}>L{req}</div></div>
          <div className="kpi" style={{ padding: "12px 14px" }}><div className="lab">Rated</div><div className="val" style={{ fontSize: 18 }}>{recs.length}</div></div>
          <div className="kpi" style={{ padding: "12px 14px" }}><div className="lab">Current (avg)</div><div className="val" style={{ fontSize: 18 }}>{cur == null ? "—" : cur.toFixed(1)}</div></div>
          <div className="kpi" style={{ padding: "12px 14px" }}><div className="lab">Gap</div><div className="val" style={{ fontSize: 18 }}><GapValue gap={gap} /></div></div>
        </div>
        <div style={{ marginBottom: 8 }}><AnchorNote anchor={data.anchor} /></div>
        {people.length === 0 ? <p style={{ fontSize: 12.5, color: "var(--muted)" }}>No ratings for this role and skill in the current filter.</p> : (
          <table><thead><tr><th>Employee</th><th>Department</th><th>Current</th><th>Gap</th></tr></thead>
            <tbody>{people.map((p, i) => <tr key={i}><td>{p[4]}</td><td>{data.matrix.departments[p[0]] ?? "—"}</td><td>{p[2].toFixed(1)}</td><td><GapValue gap={p[3]} cell /></td></tr>)}</tbody></table>
        )}
        <div style={{ marginTop: 12, textAlign: "right" }}><Link href="/gaps" className="btn ghost" style={{ textDecoration: "none" }}>Open in Gap Analysis ›</Link></div>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------------- Cycle highlights
function HighlightsTab({ data }: { data: DashboardData }) {
  const h = data.highlights;
  const cal = h.calendar;
  const blockLabel = (reason: string | null) => {
    if (!reason) return "Blocked";
    const parts = reason.split(" · ");
    const trainer = parts.includes(BEFORE_TRAINER);
    const bl = parts.filter((p) => p !== BEFORE_TRAINER);
    return [bl.length ? `Blackout: ${bl.join(", ")}` : null, trainer ? "No trainer" : null].filter(Boolean).join(" · ");
  };
  return (
    <>
      <div className="grid" data-cols style={{ gridTemplateColumns: "1fr 1.3fr", alignItems: "start", marginBottom: 16 }}>
        <div className="card">
          <CardHead title="TNA headline" href="/tna" link="Open report" extra={<span className="chip">{h.reportStatus} · {h.reportVersion}</span>} />
          <div className="grid" data-cols style={{ gridTemplateColumns: "1fr 1fr", marginBottom: 10 }}>
            <Link href="/gaps" className="kpi" style={{ textDecoration: "none", color: "inherit", display: "block" }}><div className="lab">Average gap ›</div><div className="val"><GapValue gap={h.avgGap} /></div><div style={{ fontSize: 11.5, color: "var(--muted-2)", marginTop: 5 }}>{h.c1Gaps} C1 item{h.c1Gaps === 1 ? "" : "s"} with a gap</div></Link>
            <Link href="/gaps" className="kpi" style={{ textDecoration: "none", color: "inherit", display: "block" }}><div className="lab">Perception gap ›</div><div className="val">{h.perceptionPct}%</div><div style={{ fontSize: 11.5, color: "var(--muted-2)", marginTop: 5 }}>paired ratings with |Δ| ≥ 0.3</div></Link>
          </div>
          <div style={{ marginBottom: 8 }}><AnchorNote anchor={data.anchor} /></div>
          <div style={{ fontSize: 11, fontWeight: 700, color: "var(--muted)", margin: "4px 0 6px" }}>TOP FINDINGS</div>
          {h.findings.length === 0 ? <p style={{ color: "var(--muted)", fontSize: 13 }}>Findings appear once the survey has ratings.</p> : h.findings.map((f, i) => (
            <div key={i} className="finding" style={{ marginBottom: 6 }}><span className="n">{i + 1}</span><div>{f}</div></div>
          ))}
          <Link href="/tna" className="btn" style={{ textDecoration: "none", marginTop: 8, display: "inline-block" }}>Open report</Link>
        </div>

        <div className="card">
          <CardHead title="TNI — top programmes by priority" href="/tni" link="TNI & programmes" />
          {h.programmes.length === 0 ? <p style={{ color: "var(--muted)", fontSize: 13 }}>Programmes appear once TNI has been generated.</p> : (
            <table><thead><tr><th>#</th><th>Programme</th><th>Domain</th><th>Headcount</th><th>Priority</th><th>Crit.</th></tr></thead>
              <tbody>{h.programmes.map((p, i) => <tr key={p.name}><td style={{ fontWeight: 700, color: "var(--muted)" }}>{i + 1}</td><td style={{ fontWeight: 600 }}>{p.name}</td><td style={{ color: "var(--muted)" }}>{p.domain ?? "competency"}</td><td>{p.headcount}</td><td><span className={`sev ${p.bandCls}`} style={{ marginLeft: 0 }}>{p.band}</span></td><td><span className="crit" style={critStyle(p.criticality)}>{p.criticality}</span></td></tr>)}</tbody></table>
          )}
          <div style={{ marginTop: 10, fontSize: 12.5, color: "var(--muted)" }}><b style={{ color: "var(--ink)" }}>{h.requests}</b> employee request{h.requests === 1 ? "" : "s"} → <b style={{ color: "var(--ink)" }}>{h.demandItems}</b> demand item{h.demandItems === 1 ? "" : "s"} · {h.programmeCount} programme{h.programmeCount === 1 ? "" : "s"} in total</div>
        </div>
      </div>

      <div className="card" style={{ marginBottom: 16 }}>
        <CardHead title="Roadmap — quarter by quarter" href="/roadmap" link="Roadmap" extra={<span className="chip">{h.roadmapStatus}</span>} />
        {h.roadmap.length === 0 ? <p style={{ color: "var(--muted)", fontSize: 13 }}>The roadmap appears once TNI programmes are sent to it.</p> : (
          <div className="grid" data-cols style={{ gridTemplateColumns: "repeat(4,1fr)" }}>
            {h.roadmap.map((q) => (
              <div key={q.key} style={{ border: `1px solid ${q.blocked ? "#eeccc2" : "var(--line)"}`, borderRadius: 10, padding: "12px 14px", background: q.blocked ? "#fbf1ee" : "#fff" }}>
                <div style={{ fontSize: 12, fontWeight: 700, color: q.blocked ? "var(--g-hi)" : "var(--pine)" }}>{q.label}</div>
                {q.blocked && <div style={{ fontSize: 11.5, fontWeight: 600, color: "var(--g-hi)", marginTop: 4 }}>⚠ {blockLabel(q.reason)}</div>}
                <div style={{ fontSize: 11.5, color: "var(--muted)", marginTop: 4 }}>{q.progs.length} programme{q.progs.length === 1 ? "" : "s"}</div>
                {q.progs.slice(0, 3).map((p) => <div key={p} style={{ fontSize: 12, marginTop: 3 }}>{p}</div>)}
                {q.progs.length > 3 && <div style={{ fontSize: 11, color: "var(--muted-2)" }}>+{q.progs.length - 3} more</div>}
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="card">
        <CardHead title="Training calendar snapshot" href="/calendar" link="Training calendar" extra={<span className="chip">{cal.status}</span>} />
        <div className="grid" data-cols style={{ gridTemplateColumns: "repeat(4,1fr)", marginBottom: 12 }}>
          <div className="kpi"><div className="lab">Scheduled sessions</div><div className="val">{cal.scheduled}</div></div>
          <div className="kpi"><div className="lab">People in training</div><div className="val">{cal.people.toLocaleString()}</div></div>
          <div className="kpi"><div className="lab">Cohorts</div><div className="val">{cal.cohorts}</div></div>
          <div className="kpi"><div className="lab">Blackout windows</div><div className="val">{cal.blackouts}</div></div>
        </div>
        <div style={{ fontSize: 11, fontWeight: 700, color: "var(--muted)", margin: "0 0 6px" }}>NEXT FIVE SESSIONS</div>
        {cal.next.length === 0 ? <p style={{ color: "var(--muted)", fontSize: 13 }}>No sessions scheduled yet.</p> : (
          <table><thead><tr><th>Programme</th><th>Cohort</th><th>Dates</th><th>People</th><th>Mode</th></tr></thead>
            <tbody>{cal.next.map((e, i) => <tr key={i}><td style={{ fontWeight: 600 }}>{e.name}</td><td>{e.cohort ?? "—"}</td><td>{fmtDay(e.start)} – {fmtDay(e.end)}</td><td>{e.headcount}</td><td>{e.mode}</td></tr>)}</tbody></table>
        )}
      </div>
    </>
  );
}

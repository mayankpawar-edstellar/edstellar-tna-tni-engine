"use client";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { AnchorNote, GapValue, GapLegend } from "@/components/common/GapUi";
import { gapBand, REQUIRED_SHADES } from "@/lib/rules";
import type { DashboardData } from "@/lib/analysis/dashboard";
import { useIntlTag, useT } from "@/components/i18n/I18nProvider";
import { tx } from "@/lib/i18n/config";
import { UpgradeCard, type UpgradeProps } from "@/components/plan/Upgrade";

type Mode = "required" | "gap";
interface MatrixState { mode: Mode; role: string; dept: string; level: string }
interface SavedView { id: string; name: string; stateJson: string }
const DEFAULT_STATE: MatrixState = { mode: "required", role: "All", dept: "All", level: "All" };
const BEFORE_TRAINER = "before trainer availability";

const critStyle = (c: string): React.CSSProperties => (c !== "C1" ? { background: "#eef1ee", borderColor: "#dde3de", color: "#5c6b64" } : {});
const fmtDay = (s: string, tag: string) => new Date(s + "T00:00:00Z").toLocaleDateString(tag, { day: "numeric", month: "short", timeZone: "UTC" });
/** Status and kind values from the dashboard data, translated only where shown. */
export const DASHBOARD_DISPLAY_LABELS = [tx("draft"), tx("locked"), tx("not drafted"), tx("Skill"), tx("Competency")] as const;
const avg = (a: number[]) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0);

/** A KPI card that links to its source screen. */
function Kpi({ href, label, value, sub }: { href: string; label: string; value: React.ReactNode; sub?: string }) {
  const t = useT();
  return (
    <Link href={href} className="kpi" style={{ textDecoration: "none", color: "inherit", display: "block" }} title={t("Open the source screen")}>
      <div className="lab">{label} ›</div><div className="val">{value}</div>
      {sub && <div style={{ fontSize: 11.5, color: "var(--muted-2)", marginTop: 5 }}>{sub}</div>}
    </Link>
  );
}
function CardHead({ title, href, link, extra }: { title: string; href: string; link: string; extra?: React.ReactNode }) {
  return <div className="cardhead"><h3>{title}</h3><span style={{ display: "flex", gap: 8, alignItems: "center" }}>{extra}<Link href={href} style={{ fontSize: 12, color: "var(--pine)", fontWeight: 600 }}>{link} ›</Link></span></div>;
}
function Bars({ rows, max = 12 }: { rows: { k: string; n: number }[]; max?: number }) {
  const t = useT();
  const top = Math.max(1, ...rows.map((r) => r.n));
  return (
    <div className="hbars">
      {rows.slice(0, max).map((r) => <div className="hbar-row" key={r.k}><span className="hbar-lab" title={r.k} style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{r.k}</span><div className="hbar-track"><i style={{ width: `${(r.n / top) * 100}%`, background: "var(--pine)" }} /></div><span className="hbar-val">{r.n}</span></div>)}
      {rows.length > max && <div style={{ fontSize: 11.5, color: "var(--muted)" }}>{t("+{n} more", { n: rows.length - max })}</div>}
      {rows.length === 0 && <div style={{ fontSize: 12.5, color: "var(--muted)" }}>{t("No employees yet.")}</div>}
    </div>
  );
}
/** Gap bars on a fixed 0–3 axis, coloured by the shared heat band. */
function GapBars({ rows }: { rows: { k: string; gap: number }[] }) {
  const t = useT();
  if (!rows.length) return <div style={{ fontSize: 12.5, color: "var(--muted)" }}>{t("No gaps measured yet.")}</div>;
  return (
    <div className="hbars">
      {rows.map((r) => <div className="hbar-row" key={r.k}><span className="hbar-lab" title={r.k} style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{r.k}</span><div className="hbar-track"><i style={{ width: `${Math.min(100, (r.gap / 3) * 100)}%`, background: gapBand(r.gap).color }} /></div><span className="hbar-val"><GapValue gap={r.gap} /></span></div>)}
      <div style={{ display: "grid", gridTemplateColumns: "132px 1fr 34px", gap: 12, fontSize: 10.5, color: "var(--muted-2)" }}><span /><span style={{ display: "flex", justifyContent: "space-between" }}><span>0</span><span>1</span><span>2</span><span>3</span></span><span /></div>
    </div>
  );
}

export function DashboardClient({ data, upgrade }: { data: DashboardData; upgrade?: UpgradeProps | null }) {
  const t = useT();
  const [tab, setTab] = useState<"framework" | "highlights">("framework");
  // Free trial: the framework & workforce figures stay; gap figures and highlights are the full report.
  if (upgrade) return <><FrameworkTab data={data} upgrade={upgrade} /></>;
  return (
    <>
      <div className="tabs">
        <button className={tab === "framework" ? "on" : ""} onClick={() => setTab("framework")}>{t("Framework & workforce")}</button>
        <button className={tab === "highlights" ? "on" : ""} onClick={() => setTab("highlights")}>{t("Cycle highlights")}</button>
      </div>
      {tab === "framework" ? <FrameworkTab data={data} /> : <HighlightsTab data={data} />}
    </>
  );
}

// ------------------------------------------------------------------------- Framework & workforce
function FrameworkTab({ data, upgrade }: { data: DashboardData; upgrade?: UpgradeProps | null }) {
  const t = useT();
  const f = data.framework;
  const skillsAdded = f.added.filter((a) => a.kind === "Skill").length;
  const skillsRetired = f.retired.filter((a) => a.kind === "Skill").length;
  return (
    <>
      <div className="grid" data-cols style={{ gridTemplateColumns: "repeat(6,1fr)", marginBottom: 16 }}>
        <Kpi href="/framework" label={t("Job roles")} value={f.roles} sub={t("{n} active employees", { n: data.headcount.total })} />
        <Kpi href="/framework" label={t("Skills")} value={f.skills} sub={f.domains === 1 ? t("1 domain") : t("{n} domains", { n: f.domains })} />
        <Kpi href="/framework" label={t("Competencies")} value={f.competencies} sub={f.locked ? t("Framework {version} · locked", { version: f.version }) : t("Framework {version} · draft", { version: f.version })} />
        <Kpi href="/gaps?crit=C1" label={t("C1 skills")} value={f.c1Skills} sub={f.c1Competencies === 1 ? t("1 C1 competency") : t("{n} C1 competencies", { n: f.c1Competencies })} />
        <Kpi href="/framework" label={t("Skills added this cycle")} value={skillsAdded} sub={f.added.length - skillsAdded === 1 ? t("1 competency added") : t("{n} competencies added", { n: f.added.length - skillsAdded })} />
        <Kpi href="/framework" label={t("Skills retired this cycle")} value={skillsRetired} sub={f.retired.length - skillsRetired === 1 ? t("1 competency retired") : t("{n} competencies retired", { n: f.retired.length - skillsRetired })} />
      </div>

      <div className="grid" data-cols style={{ gridTemplateColumns: "repeat(3,1fr)", alignItems: "start", marginBottom: 16 }}>
        <div className="card"><CardHead title={t("Headcount by department")} href="/import" link={t("Data import")} /><Bars rows={data.headcount.byDept} /></div>
        <div className="card"><CardHead title={t("Headcount by level")} href="/import" link={t("Data import")} /><Bars rows={data.headcount.byLevel} /></div>
        <div className="card"><CardHead title={t("Headcount by role")} href="/import" link={t("Data import")} /><Bars rows={data.headcount.byRole} /></div>
      </div>

      <div className="grid" data-cols style={{ gridTemplateColumns: "1fr 1fr 1fr", alignItems: "start", marginBottom: 16 }}>
        <div className="card">
          <CardHead title={t("Critical (C1) skills")} href="/framework" link={t("Framework")} />
          {f.c1List.length === 0 ? <p style={{ color: "var(--muted)", fontSize: 13 }}>{t("No C1 skills in the framework.")}</p> : (
            <table><thead><tr><th>{t("Skill")}</th><th>{t("Domain")}</th><th>{t("Required")}</th></tr></thead>
              <tbody>{f.c1List.map((s) => <tr key={s.name}><td style={{ fontWeight: 600 }}>{s.name}</td><td style={{ color: "var(--muted)" }}>{s.domain ?? "—"}</td><td>{s.required != null ? `L${s.required}` : "—"}</td></tr>)}</tbody></table>
          )}
        </div>
        <div className="card">
          <CardHead title={t("Competencies by criticality")} href="/framework" link={t("Framework")} />
          {f.compsByCrit.length === 0 ? <p style={{ color: "var(--muted)", fontSize: 13 }}>{t("No competencies yet.")}</p> : f.compsByCrit.map((g) => (
            <div key={g.crit} style={{ marginBottom: 10 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 5 }}><span className="crit" style={critStyle(g.crit)}>{g.crit}</span><span style={{ fontSize: 11.5, color: "var(--muted)" }}>{g.items.length}</span></div>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 5 }}>{g.items.map((c) => <span key={c.name} className="pill">{c.name}{c.manual && <b style={{ marginLeft: 5, color: "var(--brass)" }}>{t("manual")}</b>}</span>)}</div>
            </div>
          ))}
        </div>
        <div className="card">
          <CardHead title={t("Framework changes this cycle")} href="/framework" link={t("Framework")} />
          <div style={{ fontSize: 11, fontWeight: 700, color: "var(--muted)", margin: "0 0 4px" }}>{t("ADDED ({n})", { n: f.added.length })}</div>
          {f.added.length === 0 ? <div style={{ fontSize: 12.5, color: "var(--muted-2)", marginBottom: 8 }}>{t("Nothing added.")}</div> : f.added.map((a) => (
            <div key={a.kind + a.name} style={{ fontSize: 12.5, padding: "4px 0", borderBottom: "1px solid var(--line-2)" }}><b>{a.name}</b> <span style={{ color: "var(--muted)" }}>· {t(a.kind)}{a.version ? ` · ${a.version}` : ""}</span>{a.manual && <span className="chip brass" style={{ marginLeft: 6 }}>{t("manual")}</span>}</div>
          ))}
          <div style={{ fontSize: 11, fontWeight: 700, color: "var(--muted)", margin: "10px 0 4px" }}>{t("RETIRED ({n})", { n: f.retired.length })}</div>
          {f.retired.length === 0 ? <div style={{ fontSize: 12.5, color: "var(--muted-2)" }}>{t("Nothing retired.")}</div> : f.retired.map((r) => (
            <div key={r.kind + r.name} style={{ fontSize: 12.5, padding: "4px 0", borderBottom: "1px solid var(--line-2)" }}><b>{r.name}</b> <span style={{ color: "var(--muted)" }}>· {t(r.kind)}</span><div style={{ fontSize: 11.5, color: "var(--muted)" }}>{t("Reason:")} {r.reason || "—"}{r.by ? ` · ${r.by}` : ""}{r.at ? ` · ${r.at}` : ""}</div></div>
          ))}
        </div>
      </div>

      {upgrade ? <UpgradeCard {...upgrade} /> : <RoleSkillMatrix data={data} />}

      {!upgrade && <div className="grid" data-cols style={{ gridTemplateColumns: "1fr 1fr", alignItems: "start" }}>
        <div className="card"><CardHead title={t("Gap by domain")} href="/gaps" link={t("Gap analysis")} extra={<AnchorNote anchor={data.anchor} />} /><GapBars rows={data.domainGap.map((d) => ({ k: d.domain, gap: d.gap }))} /></div>
        <div className="card"><CardHead title={t("Gap by competency")} href="/gaps" link={t("Gap analysis")} extra={<AnchorNote anchor={data.anchor} />} /><GapBars rows={data.compGap.map((c) => ({ k: c.name, gap: c.gap }))} /></div>
      </div>}
    </>
  );
}

function RoleSkillMatrix({ data }: { data: DashboardData }) {
  const t = useT();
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
    const name = window.prompt(t("Name this view"));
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
      <CardHead title={t("Role × skill matrix")} href="/gaps" link={t("Gap analysis")} extra={st.mode === "gap" ? <AnchorNote anchor={data.anchor} /> : undefined} />
      <div className="filters" style={{ marginBottom: 12 }}>
        <div className="sel"><label>{t("Mode")}</label><select value={st.mode} onChange={(e) => setSt({ ...st, mode: e.target.value as Mode })}><option value="required">{t("Required level")}</option><option value="gap">{t("Average gap")}</option></select></div>
        <div className="sel"><label>{t("Role")}</label><select value={st.role} onChange={(e) => setSt({ ...st, role: e.target.value })}><option value="All">{t("All")}</option>{mx.roles.map((r) => <option key={r.title}>{r.title}</option>)}</select></div>
        <div className="sel"><label>{t("Department")}</label><select value={st.dept} onChange={(e) => setSt({ ...st, dept: e.target.value })}><option value="All">{t("All")}</option>{mx.departments.map((d) => <option key={d}>{d}</option>)}</select></div>
        <div className="sel"><label>{t("Level")}</label><select value={st.level} onChange={(e) => setSt({ ...st, level: e.target.value })}><option value="All">{t("All")}</option>{mx.levels.map((l) => <option key={l}>{l}</option>)}</select></div>
        {viewsOk && (
          <div className="sel"><label>{t("Saved views")}</label>
            <div style={{ display: "flex", gap: 6 }}>
              <select defaultValue="" onChange={(e) => { applyView(e.target.value); e.currentTarget.value = ""; }}><option value="" disabled>{views.length ? t("Apply a view…") : t("No saved views")}</option>{views.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}</select>
              <button className="btn ghost" style={{ padding: "6px 11px" }} onClick={saveView}>{t("Save view")}</button>
            </div>
          </div>
        )}
      </div>
      {viewsOk && views.length > 0 && (
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: -4, marginBottom: 10 }}>
          {views.map((v) => <span key={v.id} className="memchip" style={{ cursor: "pointer" }} onClick={() => applyView(v.id)}>{v.name}<span style={{ cursor: "pointer", color: "var(--muted-2)", fontWeight: 700, marginLeft: 6 }} title={t("Delete view")} onClick={(e) => { e.stopPropagation(); deleteView(v.id); }}>×</span></span>)}
        </div>
      )}
      {roles.length === 0 || items.length === 0 ? <div className="emptybox">{t("No role-skill mappings match the filters.")}</div> : (
        <div style={{ overflowX: "auto" }}>
          <table>
            <thead><tr><th>{t("Skill")}</th>{roles.map((r) => <th key={r.title} style={{ textAlign: "center", minWidth: 90 }}>{r.title}</th>)}</tr></thead>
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
                        <button onClick={() => setDetail({ role: r.title, key: it.key })} title={t("Open role-by-item detail")} style={{ border: 0, cursor: "pointer", fontFamily: "inherit", fontWeight: 700, fontSize: 12, padding: "4px 10px", borderRadius: 5, background: REQUIRED_SHADES[Math.max(1, Math.min(4, Math.round(req)))], color: req >= 3 ? "#fff" : "var(--ink)" }}>L{req}</button>
                      </td>
                    );
                    return <td key={k} style={{ textAlign: "center" }}><GapValue gap={cellGap(k)} cell title={t("{n} rated", { n: recsFor(k).length })} /></td>;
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
  const t = useT();
  const it = data.matrix.items.find((x) => x.key === itemKey);
  const req = data.matrix.required[`${role}|${itemKey}`] ?? 0;
  const cur = recs.length ? avg(recs.map((r) => r[2])) : null;
  const gap = cur == null ? null : Math.max(0, req - cur);
  const people = [...recs].sort((a, b) => b[3] - a[3]).slice(0, 12);
  return (
    <div onClick={onClose} style={{ position: "fixed", inset: 0, background: "rgba(20,30,25,.35)", display: "grid", placeItems: "center", zIndex: 50 }}>
      <div className="card" onClick={(e) => e.stopPropagation()} style={{ width: "min(620px, 92vw)", maxHeight: "84vh", overflowY: "auto", marginBottom: 0 }}>
        <div className="cardhead"><h3>{it?.name ?? t("Item")} · {role}</h3><button className="btn ghost" style={{ padding: "4px 10px" }} onClick={onClose}>{t("Close")}</button></div>
        <div style={{ fontSize: 12, color: "var(--muted)", marginBottom: 10 }}>{it?.domain ?? "—"} · <span className="crit" style={critStyle(it?.criticality ?? "C2")}>{it?.criticality}</span></div>
        <div className="grid" data-cols style={{ gridTemplateColumns: "repeat(4,1fr)", marginBottom: 12 }}>
          <div className="kpi" style={{ padding: "12px 14px" }}><div className="lab">{t("Required")}</div><div className="val" style={{ fontSize: 18 }}>L{req}</div></div>
          <div className="kpi" style={{ padding: "12px 14px" }}><div className="lab">{t("Rated")}</div><div className="val" style={{ fontSize: 18 }}>{recs.length}</div></div>
          <div className="kpi" style={{ padding: "12px 14px" }}><div className="lab">{t("Current (avg)")}</div><div className="val" style={{ fontSize: 18 }}>{cur == null ? "—" : cur.toFixed(1)}</div></div>
          <div className="kpi" style={{ padding: "12px 14px" }}><div className="lab">{t("Gap")}</div><div className="val" style={{ fontSize: 18 }}><GapValue gap={gap} /></div></div>
        </div>
        <div style={{ marginBottom: 8 }}><AnchorNote anchor={data.anchor} /></div>
        {people.length === 0 ? <p style={{ fontSize: 12.5, color: "var(--muted)" }}>{t("No ratings for this role and skill in the current filter.")}</p> : (
          <table><thead><tr><th>{t("Employee")}</th><th>{t("Department")}</th><th>{t("Current")}</th><th>{t("Gap")}</th></tr></thead>
            <tbody>{people.map((p, i) => <tr key={i}><td>{p[4]}</td><td>{data.matrix.departments[p[0]] ?? "—"}</td><td>{p[2].toFixed(1)}</td><td><GapValue gap={p[3]} cell /></td></tr>)}</tbody></table>
        )}
        <div style={{ marginTop: 12, textAlign: "right" }}><Link href="/gaps" className="btn ghost" style={{ textDecoration: "none" }}>{t("Open in Gap Analysis ›")}</Link></div>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------------- Cycle highlights
function HighlightsTab({ data }: { data: DashboardData }) {
  const t = useT();
  const tag = useIntlTag();
  const h = data.highlights;
  const cal = h.calendar;
  const blockLabel = (reason: string | null) => {
    if (!reason) return t("Blocked");
    const parts = reason.split(" · ");
    const trainer = parts.includes(BEFORE_TRAINER);
    const bl = parts.filter((p) => p !== BEFORE_TRAINER);
    return [bl.length ? t("Blackout: {label}", { label: bl.join(", ") }) : null, trainer ? t("No trainer") : null].filter(Boolean).join(" · ");
  };
  return (
    <>
      <div className="grid" data-cols style={{ gridTemplateColumns: "1fr 1.3fr", alignItems: "start", marginBottom: 16 }}>
        <div className="card">
          <CardHead title={t("TNA headline")} href="/tna" link={t("Open report")} extra={<span className="chip">{t(h.reportStatus)} · {h.reportVersion}</span>} />
          <div className="grid" data-cols style={{ gridTemplateColumns: "1fr 1fr", marginBottom: 10 }}>
            <Link href="/gaps" className="kpi" style={{ textDecoration: "none", color: "inherit", display: "block" }}><div className="lab">{t("Average gap ›")}</div><div className="val"><GapValue gap={h.avgGap} /></div><div style={{ fontSize: 11.5, color: "var(--muted-2)", marginTop: 5 }}>{h.c1Gaps === 1 ? t("1 C1 item with a gap") : t("{n} C1 items with a gap", { n: h.c1Gaps })}</div></Link>
            <Link href="/gaps" className="kpi" style={{ textDecoration: "none", color: "inherit", display: "block" }}><div className="lab">{t("Perception gap ›")}</div><div className="val">{h.perceptionPct}%</div><div style={{ fontSize: 11.5, color: "var(--muted-2)", marginTop: 5 }}>{t("paired ratings with |Δ| ≥ 0.3")}</div></Link>
          </div>
          <div style={{ marginBottom: 8 }}><AnchorNote anchor={data.anchor} /></div>
          <div style={{ fontSize: 11, fontWeight: 700, color: "var(--muted)", margin: "4px 0 6px" }}>{t("TOP FINDINGS")}</div>
          {h.findings.length === 0 ? <p style={{ color: "var(--muted)", fontSize: 13 }}>{t("Findings appear once the survey has ratings.")}</p> : h.findings.map((f, i) => (
            <div key={i} className="finding" style={{ marginBottom: 6 }}><span className="n">{i + 1}</span><div>{f}</div></div>
          ))}
          <Link href="/tna" className="btn" style={{ textDecoration: "none", marginTop: 8, display: "inline-block" }}>{t("Open report")}</Link>
        </div>

        <div className="card">
          <CardHead title={t("TNI — top programmes by priority")} href="/tni" link={t("TNI & programmes")} />
          {h.programmes.length === 0 ? <p style={{ color: "var(--muted)", fontSize: 13 }}>{t("Programmes appear once TNI has been generated.")}</p> : (
            <table><thead><tr><th>#</th><th>{t("Programme")}</th><th>{t("Domain")}</th><th>{t("Headcount")}</th><th>{t("Priority")}</th><th>{t("Crit.")}</th></tr></thead>
              <tbody>{h.programmes.map((p, i) => <tr key={p.name}><td style={{ fontWeight: 700, color: "var(--muted)" }}>{i + 1}</td><td style={{ fontWeight: 600 }}>{p.name}</td><td style={{ color: "var(--muted)" }}>{p.domain ?? t("competency")}</td><td>{p.headcount}</td><td><span className={`sev ${p.bandCls}`} style={{ marginLeft: 0 }}>{t(p.band)}</span></td><td><span className="crit" style={critStyle(p.criticality)}>{p.criticality}</span></td></tr>)}</tbody></table>
          )}
          <div style={{ marginTop: 10, fontSize: 12.5, color: "var(--muted)" }}><b style={{ color: "var(--ink)" }}>{h.requests}</b> {h.requests === 1 ? t("employee request") : t("employee requests")} → <b style={{ color: "var(--ink)" }}>{h.demandItems}</b> {h.demandItems === 1 ? t("demand item") : t("demand items")} · {h.programmeCount === 1 ? t("1 programme in total") : t("{n} programmes in total", { n: h.programmeCount })}</div>
        </div>
      </div>

      <div className="card" style={{ marginBottom: 16 }}>
        <CardHead title={t("Roadmap — quarter by quarter")} href="/roadmap" link={t("Roadmap")} extra={<span className="chip">{t(h.roadmapStatus)}</span>} />
        {h.roadmap.length === 0 ? <p style={{ color: "var(--muted)", fontSize: 13 }}>{t("The roadmap appears once TNI programmes are sent to it.")}</p> : (
          <div className="grid" data-cols style={{ gridTemplateColumns: "repeat(4,1fr)" }}>
            {h.roadmap.map((q) => (
              <div key={q.key} style={{ border: `1px solid ${q.blocked ? "#eeccc2" : "var(--line)"}`, borderRadius: 10, padding: "12px 14px", background: q.blocked ? "#fbf1ee" : "#fff" }}>
                <div style={{ fontSize: 12, fontWeight: 700, color: q.blocked ? "var(--g-hi)" : "var(--pine)" }}>{q.label}</div>
                {q.blocked && <div style={{ fontSize: 11.5, fontWeight: 600, color: "var(--g-hi)", marginTop: 4 }}>⚠ {blockLabel(q.reason)}</div>}
                <div style={{ fontSize: 11.5, color: "var(--muted)", marginTop: 4 }}>{q.progs.length === 1 ? t("1 programme") : t("{n} programmes", { n: q.progs.length })}</div>
                {q.progs.slice(0, 3).map((p) => <div key={p} style={{ fontSize: 12, marginTop: 3 }}>{p}</div>)}
                {q.progs.length > 3 && <div style={{ fontSize: 11, color: "var(--muted-2)" }}>{t("+{n} more", { n: q.progs.length - 3 })}</div>}
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="card">
        <CardHead title={t("Training calendar snapshot")} href="/calendar" link={t("Training calendar")} extra={<span className="chip">{t(cal.status)}</span>} />
        <div className="grid" data-cols style={{ gridTemplateColumns: "repeat(4,1fr)", marginBottom: 12 }}>
          <div className="kpi"><div className="lab">{t("Scheduled sessions")}</div><div className="val">{cal.scheduled}</div></div>
          <div className="kpi"><div className="lab">{t("People in training")}</div><div className="val">{cal.people.toLocaleString(tag)}</div></div>
          <div className="kpi"><div className="lab">{t("Cohorts")}</div><div className="val">{cal.cohorts}</div></div>
          <div className="kpi"><div className="lab">{t("Blackout windows")}</div><div className="val">{cal.blackouts}</div></div>
        </div>
        <div style={{ fontSize: 11, fontWeight: 700, color: "var(--muted)", margin: "0 0 6px" }}>{t("NEXT FIVE SESSIONS")}</div>
        {cal.next.length === 0 ? <p style={{ color: "var(--muted)", fontSize: 13 }}>{t("No sessions scheduled yet.")}</p> : (
          <table><thead><tr><th>{t("Programme")}</th><th>{t("Cohort")}</th><th>{t("Dates")}</th><th>{t("People")}</th><th>{t("Mode")}</th></tr></thead>
            <tbody>{cal.next.map((e, i) => <tr key={i}><td style={{ fontWeight: 600 }}>{e.name}</td><td>{e.cohort ?? "—"}</td><td>{fmtDay(e.start, tag)} – {fmtDay(e.end, tag)}</td><td>{e.headcount}</td><td>{e.mode}</td></tr>)}</tbody></table>
        )}
      </div>
    </>
  );
}

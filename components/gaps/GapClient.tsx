"use client";
import { useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import type { MatrixData, EmployeeProfile } from "@/lib/analysis/gaps";
import type { GapData, GapEmployee, GapRecord } from "@/components/gaps/data";
import { itemRows, perceptionGroups, perceptionShare, avg, round1, type ItemRow } from "@/components/gaps/agg";
import { AnchorNote, GapValue, GapLegend, PerceptionTag, CoverageFlag } from "@/components/common/GapUi";
import { ANCHOR_OPTIONS, ANCHOR_LABEL, REQUIRED_SHADES, levelWithName, perceptionClass, PERCEPTION_THRESHOLD, type GapAnchor } from "@/lib/rules";

export type { GapData } from "@/components/gaps/data";

const DIRCLS: Record<string, string> = { Corroborates: "corrob", Contradicts: "contra", Extends: "extend" };
const CONSEQUENCE: Record<string, string> = {
  Contradicts: "Held for review before it drives spend.",
  Extends: "Routed to framework.",
  Corroborates: "Confidence raised.",
};

type Tab = "proficiency" | "perception";
type ItemType = "skill" | "competency";
type MatrixMode = "required" | "gap";
export interface GapFilters { dept: string; bu: string; level: string; crit: string; threshold: number; fg: string | null }
/** What a saved view stores (screen "gaps"): tab, toggle, anchor and filters. */
export interface GapViewState { tab: Tab; view: ItemType; matrixMode: MatrixMode; anchor: GapAnchor; filters: GapFilters }

const NO_FILTERS: GapFilters = { dept: "All", bu: "All", level: "All", crit: "All", threshold: 0, fg: null };
const THRESHOLDS: [number, string][] = [[0, "Any gap"], [0.7, "≥ 0.7"], [1.2, "≥ 1.2"], [1.8, "≥ 1.8"], [2.4, "≥ 2.4"]];
const fmt = (n: number | null | undefined) => (n == null ? "—" : (Math.round(n * 10) / 10).toFixed(1));

export function GapClient({ data: initial }: { data: GapData }) {
  const router = useRouter();
  // `data` is the org-anchor payload unless a saved view is previewing another anchor.
  const [data, setData] = useState(initial);
  useEffect(() => setData(initial), [initial]);
  const [tab, setTab] = useState<Tab>("proficiency");
  const [view, setView] = useState<ItemType>("skill");
  const [matrixMode, setMatrixMode] = useState<MatrixMode>("gap");
  // Deep links (e.g. dashboard C1 KPI → /gaps?crit=C1) preset the criticality filter.
  const search = useSearchParams();
  const [filters, setFilters] = useState<GapFilters>(() => {
    const c = search?.get("crit");
    return c && ["C1", "C2", "C3", "C4"].includes(c) ? { ...NO_FILTERS, crit: c } : NO_FILTERS;
  });
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Shared employee-profile drill (opens on top of any other drill).
  const [profile, setProfile] = useState<EmployeeProfile | null>(null);
  const [loadingProfile, setLoadingProfile] = useState(false);
  const preview = data.anchor !== data.orgAnchor;

  async function openProfile(employeeId: string) {
    setLoadingProfile(true);
    try {
      const res = await fetch(`/api/gaps/employee?employeeId=${encodeURIComponent(employeeId)}${preview ? `&anchor=${data.anchor}` : ""}`);
      const d = await res.json();
      if (res.ok) setProfile(d.profile); else setNotice(d.error || "Could not load the profile.");
    } finally { setLoadingProfile(false); }
  }

  /** Recompute on another anchor without changing the org setting (saved-view preview). */
  async function loadAnchor(a: GapAnchor) {
    if (a === initial.orgAnchor) { setData(initial); return; }
    setBusy(true);
    try {
      const res = await fetch(`/api/gaps?anchor=${a}`);
      const d = await res.json();
      if (res.ok) setData(d.data); else setNotice(d.error || "Could not load that anchor.");
    } finally { setBusy(false); }
  }

  /** Programme Admin: change the organisation's anchor (audited; applies to every gap figure). */
  async function changeAnchor(a: GapAnchor) {
    if (a === data.orgAnchor && !preview) return;
    if (!confirm(`Change the current-level anchor to "${ANCHOR_OPTIONS.find((o) => o.value === a)?.label}"? Every gap figure (matrices, tables, consolidation, priority, IDPs) is recomputed on it for everyone.`)) return;
    setBusy(true);
    try {
      const res = await fetch("/api/settings", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ gapAnchor: a }) });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) { setNotice(d.error || "Could not change the anchor."); return; }
      setNotice(`Anchor changed — ${ANCHOR_LABEL[a]} now applies to every gap figure. The change is logged.`);
      router.refresh();
    } finally { setBusy(false); }
  }

  const state: GapViewState = { tab, view, matrixMode, anchor: data.anchor, filters };
  function applyView(s: Partial<GapViewState>) {
    const f = { ...NO_FILTERS, ...(s.filters || {}) };
    // Re-apply within the viewer's own scope: drop values that are not available to this user.
    const dropped: string[] = [];
    if (f.dept !== "All" && !data.departments.includes(f.dept)) { dropped.push(`department "${f.dept}"`); f.dept = "All"; }
    if (f.bu !== "All" && !data.businessUnits.includes(f.bu)) { dropped.push(`business unit "${f.bu}"`); f.bu = "All"; }
    if (f.level !== "All" && !data.levels.some((l) => l.key === f.level)) { dropped.push(`level "${f.level}"`); f.level = "All"; }
    setFilters(f);
    if (s.tab) setTab(s.tab);
    if (s.view) setView(s.view);
    if (s.matrixMode) setMatrixMode(s.matrixMode);
    setNotice(dropped.length ? `Some saved filters are outside your data scope and were cleared: ${dropped.join(", ")}.` : null);
    if (s.anchor && s.anchor !== data.anchor) void loadAnchor(s.anchor);
  }

  // Filtered roster and records — shared by both tabs so switching never loses filters.
  const itemMeta = useMemo(() => new Map(data.items.map((i) => [i.key, i])), [data]);
  const roster = useMemo(() => data.employees.filter((e) =>
    (filters.dept === "All" || e.dept === filters.dept) && (filters.bu === "All" || e.bu === filters.bu) && (filters.level === "All" || e.levelKey === filters.level)), [data, filters]);
  const records = useMemo(() => {
    const ids = new Set(roster.map((e) => e.id));
    return data.records.filter((r) => ids.has(r.e) && (filters.crit === "All" || itemMeta.get(r.k)?.criticality === filters.crit));
  }, [data, roster, filters.crit, itemMeta]);
  const rosterFiltered = filters.dept !== "All" || filters.bu !== "All" || filters.level !== "All";
  const scopeLabel = filters.bu !== "All" ? `Business unit: ${filters.bu}` : filters.dept !== "All" ? `Department: ${filters.dept}` : data.scope.label;
  const set = (patch: Partial<GapFilters>) => setFilters((f) => ({ ...f, ...patch }));

  return (
    <>
      <div className="ph">
        <div><h1 className="serif">Gap Analysis</h1><p>Two gaps from the same data: the <b>proficiency gap</b> (required − current) drives training needs; the <b>perception gap</b> (self − manager) is a data-quality and self-awareness signal — not a training need, and never part of the ranking. Everything is clickable — matrix cells, gap rows and people all drill down.</p></div>
      </div>

      {/* Current-level anchor (Programme Admin) + saved views */}
      <div className="card" style={{ marginBottom: 14, padding: "12px 16px", display: "flex", flexWrap: "wrap", alignItems: "center", gap: 12 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          <span style={{ fontSize: 12, fontWeight: 600, color: "var(--muted)" }}>Current-level anchor</span>
          {data.canSetAnchor ? (
            <select value={data.orgAnchor} disabled={busy} onChange={(e) => changeAnchor(e.target.value as GapAnchor)} style={{ fontFamily: "inherit", fontSize: 13, padding: "6px 10px", border: "1px solid var(--line)", borderRadius: 8 }}>
              {ANCHOR_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
          ) : <span style={{ fontSize: 12.5 }}>{ANCHOR_OPTIONS.find((o) => o.value === data.orgAnchor)?.label}</span>}
          <AnchorNote anchor={data.anchor} />
        </div>
        <div style={{ marginLeft: "auto" }}><SavedViews state={state} onApply={applyView} /></div>
        {preview && (
          <div style={{ flexBasis: "100%", fontSize: 12.5, background: "var(--brass-050)", border: "1px solid var(--brass-200)", borderRadius: 8, padding: "8px 12px", display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
            <span>Previewing a saved view on the <b>{ANCHOR_LABEL[data.anchor]}</b> anchor. The organisation&apos;s active anchor is the <b>{ANCHOR_LABEL[data.orgAnchor]}</b>; other screens use it.</span>
            <button className="btn ghost" style={{ padding: "4px 10px" }} onClick={() => loadAnchor(data.orgAnchor)}>Back to active anchor</button>
            {data.canSetAnchor && <button className="btn" style={{ padding: "4px 10px" }} onClick={() => changeAnchor(data.anchor)}>Make this the active anchor</button>}
          </div>
        )}
        {notice && <div style={{ flexBasis: "100%", fontSize: 12.5, color: "var(--muted)" }}>{notice} <span style={{ cursor: "pointer", textDecoration: "underline" }} onClick={() => setNotice(null)}>Dismiss</span></div>}
      </div>

      <div className="tabs">
        <button className={tab === "proficiency" ? "on" : ""} onClick={() => setTab("proficiency")}>Proficiency gap</button>
        <button className={tab === "perception" ? "on" : ""} onClick={() => setTab("perception")}>Perception gap</button>
      </div>

      <div className="filters">
        {tab === "proficiency" && <div className="toggle"><button className={view === "skill" ? "on" : ""} onClick={() => setView("skill")}>Skills</button><button className={view === "competency" ? "on" : ""} onClick={() => setView("competency")}>Competencies</button></div>}
        <div className="sel"><label>Department</label><select value={filters.dept} onChange={(e) => set({ dept: e.target.value })}><option>All</option>{data.departments.map((d) => <option key={d}>{d}</option>)}</select></div>
        {data.businessUnits.length > 0 && <div className="sel"><label>Business unit</label><select value={filters.bu} onChange={(e) => set({ bu: e.target.value })}><option>All</option>{data.businessUnits.map((b) => <option key={b}>{b}</option>)}</select></div>}
        <div className="sel"><label>Level</label><select value={filters.level} onChange={(e) => set({ level: e.target.value })}><option value="All">All</option>{data.levels.map((l) => <option key={l.key} value={l.key}>{l.label}</option>)}</select></div>
        <div className="sel"><label>Criticality</label><select value={filters.crit} onChange={(e) => set({ crit: e.target.value })}><option>All</option>{["C1", "C2", "C3", "C4"].map((c) => <option key={c}>{c}</option>)}</select></div>
        {tab === "proficiency" && <div className="sel"><label>Gap threshold</label><select value={filters.threshold} onChange={(e) => set({ threshold: Number(e.target.value) })}>{THRESHOLDS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></div>}
        <div className="sel"><label>Individual</label><select value="" onChange={(e) => e.target.value && openProfile(e.target.value)}><option value="">Look up an employee…</option>{roster.map((em) => <option key={em.id} value={em.id}>{em.name} · {em.dept}</option>)}</select></div>
        {tab === "proficiency" && <div className="toggle" style={{ marginLeft: "auto" }}><button className={matrixMode === "required" ? "on" : ""} onClick={() => setMatrixMode("required")}>Required</button><button className={matrixMode === "gap" ? "on" : ""} onClick={() => setMatrixMode("gap")}>Gap</button></div>}
      </div>

      {busy && <div style={{ fontSize: 12, color: "var(--muted)", marginBottom: 8 }}>Recomputing…</div>}
      {tab === "proficiency"
        ? <Proficiency data={data} roster={roster} records={records} view={view} mode={matrixMode} filters={filters} setFilters={set} rosterFiltered={rosterFiltered} scopeLabel={scopeLabel} onEmployee={openProfile} />
        : <Perception data={data} roster={roster} records={records} scopeLabel={scopeLabel} />}

      {loadingProfile && <div className="scrim" style={{ display: "grid", placeItems: "center" }}><div className="card" style={{ pointerEvents: "none" }}>Loading profile…</div></div>}
      {profile && <ProfileDrill profile={profile} scale={data.scale} onClose={() => setProfile(null)} />}
    </>
  );
}

// --------------------------------------------------------------------------- saved views
interface SavedViewRow { id: string; name: string; state: Partial<GapViewState> }

function SavedViews({ state, onApply }: { state: GapViewState; onApply: (s: Partial<GapViewState>) => void }) {
  const [views, setViews] = useState<SavedViewRow[]>([]);
  const [naming, setNaming] = useState(false);
  const [name, setName] = useState("");
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/saved-views?screen=gaps").then((r) => r.json()).then((d) => setViews(d.views || [])).catch(() => setViews([]));
  }, []);

  async function save() {
    setErr(null);
    const res = await fetch("/api/saved-views", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ screen: "gaps", name, state }) });
    const d = await res.json();
    if (!res.ok) { setErr(d.error || "Could not save the view."); return; }
    setViews((v) => [d.view, ...v.filter((x) => x.id !== d.view.id)]);
    setNaming(false); setName("");
  }
  async function remove(id: string) {
    const res = await fetch(`/api/saved-views?id=${encodeURIComponent(id)}`, { method: "DELETE" });
    if (res.ok) setViews((v) => v.filter((x) => x.id !== id));
  }

  return (
    <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
      {views.length > 0 && (
        <select value="" onChange={(e) => { const v = views.find((x) => x.id === e.target.value); if (v) onApply(v.state); }} style={{ fontFamily: "inherit", fontSize: 12.5, padding: "6px 10px", border: "1px solid var(--line)", borderRadius: 8 }}>
          <option value="">Saved views ({views.length})…</option>
          {views.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
        </select>
      )}
      {views.length > 0 && (
        <details style={{ position: "relative", fontSize: 12 }}>
          <summary style={{ cursor: "pointer", color: "var(--muted)" }}>Manage</summary>
          <div className="card" style={{ position: "absolute", right: 0, top: 22, zIndex: 20, minWidth: 220, padding: 10 }}>
            {views.map((v) => (
              <div key={v.id} style={{ display: "flex", alignItems: "center", gap: 8, padding: "4px 0" }}>
                <span style={{ flex: 1, cursor: "pointer" }} onClick={() => onApply(v.state)}>{v.name}</span>
                <button className="btn ghost" style={{ padding: "2px 8px" }} onClick={() => remove(v.id)}>Delete</button>
              </div>
            ))}
          </div>
        </details>
      )}
      {naming ? (
        <>
          <input autoFocus value={name} maxLength={80} placeholder="View name" onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && name.trim()) void save(); if (e.key === "Escape") setNaming(false); }} style={{ fontFamily: "inherit", fontSize: 12.5, padding: "6px 10px", border: "1px solid var(--line)", borderRadius: 8 }} />
          <button className="btn" style={{ padding: "6px 12px" }} disabled={!name.trim()} onClick={save}>Save</button>
          <button className="btn ghost" style={{ padding: "6px 12px" }} onClick={() => setNaming(false)}>Cancel</button>
        </>
      ) : <button className="btn ghost" style={{ padding: "6px 12px" }} onClick={() => setNaming(true)}>Save view</button>}
      {err && <span style={{ fontSize: 12, color: "var(--g-hi)" }}>{err}</span>}
    </div>
  );
}

// --------------------------------------------------------------------------- proficiency tab
interface ProfProps {
  data: GapData; roster: GapEmployee[]; records: GapRecord[]; view: ItemType; mode: MatrixMode;
  filters: GapFilters; setFilters: (p: Partial<GapFilters>) => void; rosterFiltered: boolean; scopeLabel: string;
  onEmployee: (id: string) => void;
}

function Proficiency({ data, roster, records, view, mode, filters, setFilters, rosterFiltered, scopeLabel, onEmployee }: ProfProps) {
  const [drillItem, setDrillItem] = useState<string | null>(null); // itemKey
  const [cell, setCell] = useState<{ role: string; itemKey: string } | null>(null);
  const empById = useMemo(() => new Map(data.employees.map((e) => [e.id, e])), [data]);
  const itemMeta = useMemo(() => new Map(data.items.map((i) => [i.key, i])), [data]);

  const allRows = useMemo(() => itemRows(data, records, roster, view), [data, records, roster, view]);
  const rows = allRows
    .filter((r) => filters.threshold <= 0 || r.gap >= filters.threshold)
    .filter((r) => !filters.fg || data.themeByItem[r.key]?.direction === filters.fg);
  const drill = drillItem ? allRows.find((r) => r.key === drillItem) ?? null : null;

  // Focus-group themes relevant to this toggle (net-new Extends findings sit with skills).
  const themes = data.themes.filter((t) => (t.itemKey ? itemMeta.get(t.itemKey)?.type === view : view === "skill"));
  const pickFg = (dir: string) => setFilters({ fg: filters.fg === dir ? null : dir });

  return (
    <>
      <div className="anchornote"><div><b>Proficiency gap = required − current</b>, current on the active anchor (<AnchorNote anchor={data.anchor} />); a Department Head calibration replaces the manager rating, and self is the low-confidence fallback where there is no manager rating. Click a <b>matrix cell</b> for its detail, a <b>gap row</b> for the people behind it, or a <b>person</b> for their full profile.</div></div>

      {mode === "required"
        ? <RequiredMatrix data={data} roster={roster} view={view} crit={filters.crit} rosterFiltered={rosterFiltered} onCell={(role, itemKey) => setCell({ role, itemKey })} />
        : <EmployeeGapMatrix data={data} roster={roster} records={records} view={view} crit={filters.crit} onEmployee={onEmployee} />}

      {themes.length > 0 && <TriPanel themes={themes} active={filters.fg} onPick={pickFg} />}
      {filters.fg && <TriBanner dir={filters.fg} count={rows.length} extendNames={themes.filter((t) => t.direction === "Extends").map((t) => t.name)} onClear={() => setFilters({ fg: null })} />}

      <div className="card pad0">
        <div style={{ padding: "14px 20px", borderBottom: "1px solid var(--line)", display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
          <div style={{ fontSize: 12.5, color: "var(--muted)" }}><b style={{ color: "var(--ink)" }}>{rows.length}</b> {view === "skill" ? "skill" : "competency"} gap{rows.length === 1 ? "" : "s"} · <span>Scope: <b style={{ color: "var(--ink)" }}>{scopeLabel}</b></span>{filters.fg && <> · <span className={`tag ${DIRCLS[filters.fg]}`}>{filters.fg}</span></>}</div>
          <div style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap" }}><GapLegend /><AnchorNote anchor={data.anchor} /></div>
        </div>
        <div style={{ overflowX: "auto" }}>
          <table>
            <thead><tr><th>{view === "skill" ? "Skill" : "Competency"}</th>{view === "skill" && <th>Domain</th>}<th>Required</th><th>Current (anchored)</th><th>Gap</th><th>Response coverage</th><th>Affected</th><th>Criticality</th></tr></thead>
            <tbody>
              {rows.length === 0 ? <tr><td colSpan={view === "skill" ? 8 : 7} style={{ textAlign: "center", color: "var(--muted)", padding: 28 }}>No gaps match these filters at this threshold.</td></tr> :
                rows.map((r) => {
                  const th = data.themeByItem[r.key];
                  return (
                    <tr key={r.key} className="clickrow" onClick={() => setDrillItem(r.key)}>
                      <td style={{ fontWeight: 600 }}>{r.name}{th?.direction && <><br /><span className={`tag ${DIRCLS[th.direction]}`} style={{ marginTop: 3 }} title={`Root cause: ${th.rootCause} — ${th.name}`}>FG: {th.direction}</span></>}</td>
                      {view === "skill" && <td>{r.domain ? <span className="pill">{r.domain}</span> : <span style={{ color: "var(--muted-2)" }}>—</span>}</td>}
                      <td>{fmt(r.avgRequired)}</td><td>{fmt(r.avgCurrent)}</td>
                      <td><GapValue gap={r.gap} cell /></td>
                      <td><CoverageFlag pct={r.coverage} /><div style={{ fontSize: 10.5, color: "var(--muted-2)" }}>{r.rated} of {r.inScope}</div></td>
                      <td>{r.headcount}</td>
                      <td><span className="crit" style={r.criticality !== "C1" ? { background: "#eef1ee", borderColor: "#dde3de", color: "#5c6b64" } : {}}>{r.criticality}</span></td>
                    </tr>
                  );
                })}
            </tbody>
          </table>
        </div>
      </div>

      {cell && <RoleItemDetail data={data} roster={roster} records={records} cell={cell} rosterFiltered={rosterFiltered} onClose={() => setCell(null)} onEmployee={(id) => { setCell(null); onEmployee(id); }} />}
      {drill && <ItemDrill data={data} item={drill} records={records} empById={empById} onClose={() => setDrillItem(null)} onEmployee={(id) => { setDrillItem(null); onEmployee(id); }} />}
    </>
  );
}

/** Required mode: role × item (required level, four-step shade); a cell opens the role-by-item detail. */
function RequiredMatrix({ data, roster, view, crit, rosterFiltered, onCell }: { data: GapData; roster: GapEmployee[]; view: ItemType; crit: string; rosterFiltered: boolean; onCell: (role: string, itemKey: string) => void }) {
  const base: MatrixData = view === "skill" ? data.matrixSkills : data.matrixComps;
  const heldRoles = new Set(roster.map((e) => e.role));
  const roles = rosterFiltered ? base.roles.filter((r) => heldRoles.has(r)) : base.roles;
  const items = base.items.filter((it) => (crit === "All" || it.criticality === crit) && roles.some((r) => base.cells[`${r}|${it.key}`]?.required != null));
  if (!roles.length || !items.length) return <div className="card" style={{ marginBottom: 16, color: "var(--muted)", textAlign: "center" }}>No employees match these filters.</div>;
  return (
    <div className="card pad0" style={{ marginBottom: 16, overflow: "hidden" }}>
      <div style={{ padding: "14px 20px 6px" }}><h3>{view === "skill" ? "Role × skill" : "Role × competency"} matrix — required level</h3><p style={{ color: "var(--muted)", fontSize: 12, margin: "2px 0 0" }}>Required level per role (framework), shaded L1–L4. Click a filled cell for the role-by-item detail. “·” = not required by that role.</p></div>
      <div className="matrix-wrap" style={{ padding: "8px 20px 16px", overflowX: "auto" }}>
        <table className="smatrix">
          <thead><tr><th className="rl">{view === "skill" ? "Skill" : "Competency"}</th>{roles.map((r) => <th key={r}>{r}</th>)}</tr></thead>
          <tbody>
            {items.map((it) => (
              <tr key={it.key}>
                <td className="rl">{it.name}</td>
                {roles.map((role) => {
                  const c = base.cells[`${role}|${it.key}`];
                  if (!c || c.required == null) return <td key={role} className="hc"><div style={{ background: "#f4f6f3", color: "var(--muted-2)" }}>·</div></td>;
                  const lvl = Math.max(1, Math.min(4, Math.round(c.required)));
                  return <td key={role} className="hc"><div title={`${role} · ${it.name}: required ${levelWithName(c.required)}`} style={{ background: REQUIRED_SHADES[lvl], color: lvl >= 3 ? "#fff" : "var(--ink)", cursor: "pointer" }} onClick={() => onCell(role, it.key)}>{c.required}</div></td>;
                })}
              </tr>
            ))}
          </tbody>
        </table>
        <div style={{ display: "flex", gap: 10, fontSize: 11.5, color: "var(--muted)", marginTop: 8 }}>{[1, 2, 3, 4].map((l) => <span key={l} style={{ display: "inline-flex", alignItems: "center", gap: 5 }}><i style={{ width: 11, height: 11, borderRadius: 3, background: REQUIRED_SHADES[l] }} />L{l}</span>)}</div>
      </div>
    </div>
  );
}

/** Gap mode: employee × item — each cell is the person's anchored gap; a cell opens the individual profile. */
function EmployeeGapMatrix({ data, roster, records, view, crit, onEmployee }: { data: GapData; roster: GapEmployee[]; records: GapRecord[]; view: ItemType; crit: string; onEmployee: (id: string) => void }) {
  const roleRank = useMemo(() => new Map(data.roles.map((r, i) => [r, i])), [data]);
  const recMap = useMemo(() => new Map(records.filter((r) => r.t === view).map((r) => [`${r.e}|${r.k}`, r])), [records, view]);
  const ratedEmp = useMemo(() => new Set(records.filter((r) => r.t === view).map((r) => r.e)), [records, view]);
  const people = roster.filter((e) => ratedEmp.has(e.id))
    .sort((a, b) => (roleRank.get(a.role) ?? 999) - (roleRank.get(b.role) ?? 999) || a.role.localeCompare(b.role) || a.name.localeCompare(b.name));
  const items = data.items.filter((it) => it.type === view && (crit === "All" || it.criticality === crit) && people.some((p) => data.roleItems[p.role]?.[it.key] != null));
  return (
    <div className="card pad0" style={{ marginBottom: 16, overflow: "hidden" }}>
      <div style={{ padding: "14px 20px 6px", display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 10, flexWrap: "wrap" }}>
        <div><h3>Employee × {view === "skill" ? "skill" : "competency"} matrix — gap</h3><p style={{ color: "var(--muted)", fontSize: 12, margin: "2px 0 0" }}>Each cell is that person&apos;s anchored gap. “·” = the role does not require the item; “–” = required but not rated. Click a cell for the individual gap profile.</p></div>
        <GapLegend />
      </div>
      {people.length === 0 || items.length === 0 ? <div style={{ padding: "18px 20px 22px", color: "var(--muted)", textAlign: "center" }}>No employees match these filters.</div> : (
        <div className="matrix-wrap" style={{ padding: "8px 20px 16px", overflow: "auto", maxHeight: 560 }}>
          <table className="smatrix">
            <thead><tr><th className="rl" style={{ position: "sticky", top: 0, zIndex: 1 }}>Employee</th><th className="rl" style={{ position: "sticky", top: 0, zIndex: 1 }}>Role</th>{items.map((it) => <th key={it.key} style={{ position: "sticky", top: 0, zIndex: 1 }}>{it.name}</th>)}</tr></thead>
            <tbody>
              {people.map((p) => (
                <tr key={p.id}>
                  <td className="rl">{p.name}</td>
                  <td className="rl" style={{ fontWeight: 400, color: "var(--muted)" }}>{p.role}</td>
                  {items.map((it) => {
                    const required = data.roleItems[p.role]?.[it.key];
                    if (required == null) return <td key={it.key} style={{ textAlign: "center", color: "var(--muted-2)" }}>·</td>;
                    const r = recMap.get(`${p.id}|${it.key}`);
                    if (!r) return <td key={it.key} style={{ textAlign: "center", color: "var(--muted-2)" }} title="Required, not rated">–</td>;
                    return <td key={it.key} style={{ textAlign: "center", padding: 2, cursor: "pointer" }} onClick={() => onEmployee(p.id)}><GapValue gap={r.gap} cell title={`${p.name} · ${it.name}: required ${r.req}, current ${fmt(r.cur)}${r.low ? " (self only)" : ""}${r.cal ? " (calibrated)" : ""}`} /></td>;
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

/** Role-by-item detail: current = average of the anchored ratings of the employees holding that role. */
function RoleItemDetail({ data, roster, records, cell, rosterFiltered, onClose, onEmployee }: { data: GapData; roster: GapEmployee[]; records: GapRecord[]; cell: { role: string; itemKey: string }; rosterFiltered: boolean; onClose: () => void; onEmployee: (id: string) => void }) {
  const it = data.items.find((i) => i.key === cell.itemKey);
  const mx = it?.type === "competency" ? data.matrixComps : data.matrixSkills;
  const c = mx.cells[`${cell.role}|${cell.itemKey}`];
  const req = c?.required ?? data.roleItems[cell.role]?.[cell.itemKey] ?? 0;
  const holders = new Map(roster.filter((e) => e.role === cell.role).map((e) => [e.id, e]));
  const inRole = records.filter((r) => r.k === cell.itemKey && holders.has(r.e)).map((r) => ({ r, e: holders.get(r.e)! })).sort((a, b) => b.r.gap - a.r.gap);
  // The matrix cell already carries the plain average for the full scope; recompute only when the roster is narrowed.
  const current = rosterFiltered || c?.avgCurrent == null ? (inRole.length ? round1(avg(inRole.map((x) => x.r.cur))) : null) : c.avgCurrent;
  const gap = current == null ? null : round1(Math.max(0, req - current));
  const reqLevel = Math.round(req);
  return (
    <>
      <div className="scrim" onClick={onClose} />
      <div className="drill">
        <div className="dh"><div><div style={{ fontSize: 11, color: "var(--brass)", fontWeight: 700 }}>{it?.type === "competency" ? "COMPETENCY" : "SKILL"} × ROLE</div><h3>{it?.name ?? "—"}</h3><div style={{ fontSize: 12.5, color: "var(--muted)", marginTop: 2 }}>{cell.role}{it?.domain ? ` · ${it.domain}` : it?.type === "competency" ? " · Competency" : ""} · criticality {it?.criticality ?? "—"}</div></div><button className="xbtn" onClick={onClose}>×</button></div>
        <div className="db">
          <div style={{ marginBottom: 10 }}><AnchorNote anchor={data.anchor} /></div>
          <div className="grid" style={{ gridTemplateColumns: "1fr 1fr 1fr", gap: 10, marginBottom: 16 }}>
            <div className="kpi" style={{ padding: "12px 14px" }}><div className="lab">Required</div><div className="val" style={{ fontSize: 18 }}>{levelWithName(req)}</div></div>
            <div className="kpi" style={{ padding: "12px 14px" }}><div className="lab">Current (avg, anchored)</div><div className="val" style={{ fontSize: 18 }}>{fmt(current)}</div></div>
            <div className="kpi" style={{ padding: "12px 14px" }}><div className="lab">Gap</div><div className="val" style={{ fontSize: 18 }}><GapValue gap={gap} /></div></div>
          </div>
          <h4 style={{ fontFamily: "var(--font-display)", fontSize: 15, margin: "6px 0 8px" }}>Level descriptors</h4>
          <div className="card pad0" style={{ border: "1px solid var(--line)", marginBottom: 16 }}><table><tbody>
            {data.scale.map((s) => <tr key={s.level} style={s.level === reqLevel ? { background: "var(--pine-050)" } : undefined}><td style={{ width: 150, fontWeight: 600 }}>{s.name} (L{s.level}){s.level === reqLevel && <span className="customtag">required</span>}</td><td style={{ color: "#33403a", fontSize: 12.5 }}>{s.descriptor}</td></tr>)}
          </tbody></table></div>
          <h4 style={{ fontFamily: "var(--font-display)", fontSize: 15, margin: "6px 0 8px" }}>{cell.role} — employees in scope <span style={{ fontWeight: 400, color: "var(--muted)", fontSize: 12 }}>({inRole.length})</span></h4>
          <div className="card pad0" style={{ border: "1px solid var(--line)" }}><table>
            <thead><tr><th>Name</th><th>Department</th><th>Level</th><th>Current (anchored)</th><th>Gap</th></tr></thead>
            <tbody>{inRole.length ? inRole.map(({ r, e }) => (
              <tr key={e.id} className="clickrow" onClick={() => onEmployee(e.id)}><td style={{ fontWeight: 600 }}>{e.name}</td><td><span className="pill">{e.dept}</span></td><td>{e.levelLabel}</td><td>{fmt(r.cur)}{r.low && <span className="lowconf" title="No manager rating — self used">self</span>}</td><td><GapValue gap={r.gap} /></td></tr>
            )) : <tr><td colSpan={5} style={{ textAlign: "center", color: "var(--muted)", padding: 16 }}>No rated employees in this role.</td></tr>}</tbody>
          </table></div>
          <div style={{ fontSize: 11.5, color: "var(--muted-2)", marginTop: 10 }}>Required level is from the framework; current is the plain average of the anchored ratings of the employees holding this role (not a modelled estimate), and gap = required − that average. Click a person for their full gap profile.</div>
        </div>
      </div>
    </>
  );
}

/** Gap row → item drill-down: required, headcount, coverage, focus-group banner, derivation, people. */
function ItemDrill({ data, item, records, empById, onClose, onEmployee }: { data: GapData; item: ItemRow; records: GapRecord[]; empById: Map<string, GapEmployee>; onClose: () => void; onEmployee: (id: string) => void }) {
  const people = records.filter((r) => r.k === item.key).sort((a, b) => b.gap - a.gap);
  const th = data.themeByItem[item.key];
  return (
    <>
      <div className="scrim" onClick={onClose} />
      <div className="drill">
        <div className="dh"><div><div style={{ fontSize: 11, color: "var(--brass)", fontWeight: 700 }}>{item.type === "competency" ? "COMPETENCY GAP" : "SKILL GAP"}</div><h3>{item.name}</h3><div style={{ fontSize: 12.5, color: "var(--muted)", marginTop: 2 }}>{item.domain ? `${item.domain} · ` : ""}criticality {item.criticality}</div></div><button className="xbtn" onClick={onClose}>×</button></div>
        <div className="db">
          <div className="grid" style={{ gridTemplateColumns: "1fr 1fr 1fr", gap: 10, marginBottom: 16 }}>
            <div className="kpi" style={{ padding: "12px 14px" }}><div className="lab">Required</div><div className="val" style={{ fontSize: 17 }}>{levelWithName(item.avgRequired)}</div>{item.reqLevels.length > 1 && <div style={{ fontSize: 11, color: "var(--muted)" }}>varies by role: {item.reqLevels.join(", ")}</div>}</div>
            <div className="kpi" style={{ padding: "12px 14px" }}><div className="lab">Affected headcount</div><div className="val" style={{ fontSize: 18 }}>{item.headcount}</div></div>
            <div className="kpi" style={{ padding: "12px 14px" }}><div className="lab">Response coverage</div><div className="val" style={{ fontSize: 15 }}><CoverageFlag pct={item.coverage} /></div><div style={{ fontSize: 11, color: "var(--muted)" }}>{item.rated} rated of {item.inScope} in scope</div></div>
          </div>
          {item.lowConfidence && <div className="provbox" style={{ borderColor: "#e8b7a6", background: "#fbefeb" }}><b>Low confidence.</b> Fewer than 60% of the in-scope employees were rated on this item, so it does not drive spend.</div>}
          {th?.direction && (
            <div style={{ background: th.direction === "Contradicts" ? "#f7e4de" : th.direction === "Extends" ? "var(--brass-050)" : "#e3efe8", border: "1px solid var(--line)", borderRadius: 10, padding: "12px 14px", marginBottom: 16 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 4, flexWrap: "wrap" }}><span className={`tag ${DIRCLS[th.direction]}`}>Focus groups: {th.direction}</span><span style={{ fontSize: 11.5, fontWeight: 700 }}>Root cause: {th.rootCause}</span></div>
              <div style={{ fontSize: 12.5, color: "#33403a" }}>{th.name}. <b>{th.direction} — {CONSEQUENCE[th.direction] ?? ""}</b></div>
            </div>
          )}
          <div className="provbox"><b>How current was derived.</b> {item.type === "skill" ? "Skills: from the survey proficiency rating" : "Competencies: from the average of three behavioural statements"}, on the active anchor (<AnchorNote anchor={data.anchor} />). A Department Head calibration replaces the manager rating where one exists; self is the low-confidence fallback without a manager rating.</div>
          <div style={{ fontSize: 12, color: "var(--muted)", margin: "8px 0" }}>Click a name to see that person&apos;s full gap profile.</div>
          <div className="card pad0" style={{ border: "1px solid var(--line)", overflowX: "auto" }}><table>
            <thead><tr><th>Employee</th><th>Department</th><th>Level</th><th>Self</th><th>Manager</th><th>Gap</th></tr></thead>
            <tbody>{people.length ? people.map((r) => {
              const e = empById.get(r.e);
              return (
                <tr key={r.e} className="clickrow" onClick={() => onEmployee(r.e)}>
                  <td style={{ fontWeight: 600 }}>{e?.name ?? "—"}<div style={{ fontSize: 11, fontWeight: 400, color: "var(--muted)" }}>{e?.role}</div></td>
                  <td><span className="pill">{e?.dept ?? "—"}</span></td><td>{e?.levelLabel ?? "—"}</td>
                  <td>{fmt(r.self)}</td>
                  <td>{fmt(r.mgr)}{r.cal && <span className="customtag" title={`Calibrated by the Department Head (manager rated ${fmt(r.mgrO)})`}>cal.</span>}{r.low && <span className="lowconf">no rating</span>}</td>
                  <td><GapValue gap={r.gap} /></td>
                </tr>
              );
            }) : <tr><td colSpan={6} style={{ textAlign: "center", color: "var(--muted)", padding: 16 }}>No employees match these filters.</td></tr>}</tbody>
          </table></div>
        </div>
      </div>
    </>
  );
}

// --------------------------------------------------------------------------- individual profile
export function ProfileDrill({ profile, scale, onClose, planHref }: { profile: EmployeeProfile; scale: GapData["scale"]; onClose: () => void; planHref?: string }) {
  const initials = profile.name.split(/\s+/).map((w) => w[0]).join("").replace(".", "").slice(0, 2).toUpperCase();
  const row = (x: EmployeeProfile["skills"][number]) => {
    const flagged = x.perception != null && Math.abs(x.perception) >= PERCEPTION_THRESHOLD;
    const cls = perceptionClass(x.perception);
    return (
      <tr key={x.itemKey ?? x.name}>
        <td style={{ fontWeight: 600 }}>{x.name}</td><td>{x.required}</td><td>{fmt(x.self)}</td>
        <td>{fmt(x.manager)}{x.calibrated && <span className="customtag" title={`Calibrated (manager rated ${fmt(x.managerOriginal)})`}>cal.</span>}</td>
        <td>{x.current == null ? "—" : fmt(x.current)}{x.current != null && x.managerOriginal == null && x.manager == null && <span className="lowconf" title="No manager rating — self used">self</span>}</td>
        <td>{x.current == null ? <span style={{ color: "var(--muted-2)" }}>not rated</span> : <GapValue gap={x.gap} />}</td>
        <td style={flagged ? { background: cls === "Over-confident" ? "var(--g-hi-bg)" : "var(--brass-050)" } : undefined}>
          {x.perception == null ? <span style={{ color: "var(--muted-2)" }}>—</span> : <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}><b style={{ color: flagged ? (x.perception > 0 ? "var(--g-hi)" : "#2c5b8f") : "var(--muted)" }}>{x.perception > 0 ? "+" : ""}{fmt(x.perception)}</b>{flagged && <PerceptionTag delta={x.perception} />}{flagged && <span style={{ fontSize: 11, color: "var(--muted)" }}>{x.perception > 0 ? "over" : "under"}</span>}</span>}
        </td>
      </tr>
    );
  };
  void scale;
  const head = (label: string) => <thead><tr><th>{label}</th><th>Required</th><th>Self</th><th>Manager</th><th>Current (anchored)</th><th>Gap</th><th>Δ perception</th></tr></thead>;
  return (
    <>
      <div className="scrim" onClick={onClose} style={{ zIndex: 60 }} />
      <div className="drill" style={{ zIndex: 61 }}>
        <div className="dh"><div className="ava" style={{ width: 44, height: 44 }}>{initials}</div><div><div style={{ fontSize: 11, color: "var(--brass)", fontWeight: 700 }}>INDIVIDUAL GAP PROFILE</div><h3>{profile.name}</h3><div style={{ fontSize: 12.5, color: "var(--muted)", marginTop: 2 }}>{profile.role} · {profile.department} · {profile.levelLabel ?? profile.level} · {profile.managerName ? `reports to ${profile.managerName}` : "no manager"}</div></div><button className="xbtn" onClick={onClose}>×</button></div>
        <div className="db">
          <div className="grid" style={{ gridTemplateColumns: "1fr 1fr 1fr", gap: 12, marginBottom: 16 }}>
            <div className="kpi"><div className="lab">Avg skill gap</div><div className="val" style={{ fontSize: 24 }}><GapValue gap={profile.avgSkillGap} /></div></div>
            <div className="kpi"><div className="lab">Avg competency gap</div><div className="val" style={{ fontSize: 24 }}><GapValue gap={profile.avgCompGap} /></div></div>
            <div className="kpi"><div className="lab">Biggest gap</div><div className="val" style={{ fontSize: 15 }}>{profile.biggest?.name ?? "—"}<small> {profile.biggest ? fmt(profile.biggest.gap) : ""}</small></div></div>
          </div>
          <div className="provbox"><AnchorNote anchor={profile.anchor} /> <b>Current</b> follows the active anchor (calibrated values first; self where there is no manager rating). <b>Δ perception</b> = self − manager&apos;s original rating; highlighted when |Δ| ≥ 0.3 (over / under-confident). No perception is shown without a manager rating.</div>
          <h4 style={{ fontFamily: "var(--font-display)", fontSize: 15, margin: "6px 0 8px" }}>Skills ({profile.skills.length})</h4>
          <div className="card pad0" style={{ border: "1px solid var(--line)", marginBottom: 16, overflowX: "auto" }}><table>{head("Skill")}<tbody>{profile.skills.length ? profile.skills.map(row) : <tr><td colSpan={7} style={{ textAlign: "center", color: "var(--muted)", padding: 14 }}>No skills mapped to this role.</td></tr>}</tbody></table></div>
          <h4 style={{ fontFamily: "var(--font-display)", fontSize: 15, margin: "6px 0 8px" }}>Competencies ({profile.competencies.length})</h4>
          <div className="card pad0" style={{ border: "1px solid var(--line)", overflowX: "auto" }}><table>{head("Competency")}<tbody>{profile.competencies.length ? profile.competencies.map(row) : <tr><td colSpan={7} style={{ textAlign: "center", color: "var(--muted)", padding: 14 }}>No competencies mapped to this role.</td></tr>}</tbody></table></div>
          <div style={{ marginTop: 16, display: "flex", justifyContent: "flex-end" }}><Link href={planHref ?? `/idp?emp=${encodeURIComponent(profile.employeeId)}`} className="btn" style={{ textDecoration: "none" }}>View {profile.name.split(/\s+/)[0]}&apos;s development plan ›</Link></div>
        </div>
      </div>
    </>
  );
}

// --------------------------------------------------------------------------- perception tab
function Perception({ data, roster, records, scopeLabel }: { data: GapData; roster: GapEmployee[]; records: GapRecord[]; scopeLabel: string }) {
  const empById = useMemo(() => new Map(roster.map((e) => [e.id, e])), [roster]);
  const itemMeta = useMemo(() => new Map(data.items.map((i) => [i.key, i])), [data]);
  const share = perceptionShare(records);
  const byDept = perceptionGroups(records, (r) => empById.get(r.e)?.dept ?? "—", (k) => k);
  const byItem = perceptionGroups(records, (r) => r.k, (k) => itemMeta.get(k)?.name ?? k);
  const noMgr = new Set(records.filter((r) => r.mgrO == null).map((r) => r.e)).size;
  return (
    <>
      <div className="card" style={{ marginBottom: 16, background: "var(--pine-050)", borderColor: "var(--pine-200)" }}>
        <h3 style={{ marginBottom: 6 }}>What the perception gap is</h3>
        <p style={{ fontSize: 13, color: "#2c4a40", margin: 0 }}>Perception gap = <b>self rating − manager rating</b> for the same person and item. It is a <b>data-quality and self-awareness signal</b>, not a training need, and it never enters the gap-importance ranking. Each comparison is <b>Aligned</b> (|Δ| &lt; 0.3), <b>Over-confident</b> (Δ ≥ +0.3, the real gap may be larger) or <b>Under-confident</b> (Δ ≤ −0.3, may need confidence or exposure). No perception gap is computed for people without a manager rating{noMgr ? ` (${noMgr} in this view)` : ""}.</p>
      </div>
      <div style={{ fontSize: 12.5, color: "var(--muted)", marginBottom: 8 }}>Scope: <b style={{ color: "var(--ink)" }}>{scopeLabel}</b> · {share.paired} paired self + manager comparisons</div>
      <div className="grid" data-cols style={{ gridTemplateColumns: "repeat(3,1fr)", marginBottom: 18 }}>
        <div className="dirbucket"><div className="big" style={{ color: "var(--g-ok)" }}>{share.aligned}%</div><div className="lab" style={{ color: "var(--g-ok)" }}>Aligned</div><div className="ds">|Δ| &lt; 0.3. Self and manager agree; the proficiency gap here is trustworthy.</div></div>
        <div className="dirbucket"><div className="big" style={{ color: "var(--g-hi)" }}>{share.over}%</div><div className="lab" style={{ color: "var(--g-hi)" }}>Over-confident</div><div className="ds">Δ ≥ +0.3. The real gap may be larger than the employee thinks.</div></div>
        <div className="dirbucket"><div className="big" style={{ color: "var(--brass)" }}>{share.under}%</div><div className="lab" style={{ color: "var(--brass)" }}>Under-confident</div><div className="ds">Δ ≤ −0.3. May need confidence or exposure, not training.</div></div>
      </div>
      {share.paired === 0 ? <div className="emptybox">No paired self + manager ratings match these filters.</div> : (
        <>
          <div className="card pad0" style={{ marginBottom: 16 }}>
            <div style={{ padding: "14px 20px", borderBottom: "1px solid var(--line)", fontSize: 12.5, color: "var(--muted)" }}>By department — sorted by |Δ| descending.</div>
            <table>
              <thead><tr><th>Department</th><th>Self</th><th>Manager</th><th>Δ</th><th>Class</th></tr></thead>
              <tbody>{byDept.map((r) => <tr key={r.key}><td style={{ fontWeight: 600 }}>{r.label}</td><td>{fmt(r.avgSelf)}</td><td>{fmt(r.avgManager)}</td><td><Delta d={r.delta} /></td><td><PerceptionTag delta={r.delta} /></td></tr>)}</tbody>
            </table>
          </div>
          <div className="card pad0" style={{ marginBottom: 16 }}>
            <div style={{ padding: "14px 20px", borderBottom: "1px solid var(--line)", fontSize: 12.5, color: "var(--muted)" }}>Widest item-level divergence — sorted by |Δ| descending. A finding, not a need.</div>
            <table>
              <thead><tr><th>Item</th><th>Type</th><th>Avg self</th><th>Avg manager</th><th>Δ</th><th>Class</th><th>Comparisons</th></tr></thead>
              <tbody>{byItem.map((r) => <tr key={r.key}><td style={{ fontWeight: 600 }}>{r.label}</td><td style={{ color: "var(--muted)", fontSize: 12 }}>{itemMeta.get(r.key)?.type === "competency" ? "Competency" : "Skill"}</td><td>{fmt(r.avgSelf)}</td><td>{fmt(r.avgManager)}</td><td><Delta d={r.delta} /></td><td><PerceptionTag delta={r.delta} /></td><td>{r.n}</td></tr>)}</tbody>
            </table>
          </div>
        </>
      )}
      {data.themes.length > 0 && <TriPanel themes={data.themes} />}
    </>
  );
}

function Delta({ d }: { d: number }) {
  return <span style={{ fontWeight: 700, color: d >= PERCEPTION_THRESHOLD ? "var(--g-hi)" : d <= -PERCEPTION_THRESHOLD ? "var(--brass)" : "var(--muted)" }}>{d > 0 ? "+" : ""}{d.toFixed(1)}</span>;
}

// --------------------------------------------------------------------------- focus-group panel
const TRI_LABEL: Record<string, string> = { Corroborates: "corroborate", Contradicts: "contradict", Extends: "extend" };

function TriPanel({ themes, active = null, onPick }: { themes: GapData["themes"]; active?: string | null; onPick?: (dir: string) => void }) {
  const count = (d: string) => themes.filter((t) => t.direction === d).length;
  return (
    <div className="card" style={{ marginBottom: 16, borderLeft: "3px solid var(--brass)" }}>
      <div className="cardhead"><h3>Focus groups say <span style={{ fontWeight: 400, color: "var(--muted)", fontSize: 12.5 }}>— the third input, triangulated against these gaps</span></h3>
        <div style={{ display: "flex", gap: 6 }}>{["Corroborates", "Contradicts", "Extends"].map((d) => {
          const on = active === d;
          return <span key={d} className={`tag ${DIRCLS[d]}`} onClick={onPick ? () => onPick(d) : undefined} title={onPick ? `Filter the gaps table to ${TRI_LABEL[d]} gaps` : undefined} style={{ cursor: onPick ? "pointer" : "default", userSelect: "none", ...(on ? { outline: "2px solid var(--ink)", outlineOffset: 1, fontWeight: 800 } : {}) }}>{count(d)} {TRI_LABEL[d]}{on ? " ✕" : ""}</span>;
        })}</div>
      </div>
      {onPick && <div style={{ fontSize: 11, color: "var(--muted-2)", margin: "-4px 0 10px" }}>Click a verdict to filter the gaps table to the items carrying it{active ? <> — <b>showing {active}</b>. <span style={{ cursor: "pointer", textDecoration: "underline" }} onClick={() => onPick(active)}>Clear</span></> : "."}</div>}
      <div style={{ display: "grid", gap: 7 }}>
        {themes.map((t, i) => (
          <div key={i} style={{ display: "flex", alignItems: "center", gap: 10, fontSize: 12.5, cursor: onPick ? "pointer" : "default", flexWrap: "wrap" }} onClick={onPick ? () => onPick(t.direction) : undefined}>
            <span className={`tag ${DIRCLS[t.direction]}`} style={{ flex: "0 0 auto" }}>{t.direction}</span>
            <span style={{ fontWeight: 600 }}>{t.item ?? "Net-new"}</span>
            <span style={{ color: "var(--muted)" }}>{t.name}</span>
            <span className="rootcause" style={{ marginLeft: "auto" }}>root cause: {t.rootCause}</span>
          </div>
        ))}
      </div>
      <div style={{ fontSize: 11.5, color: "var(--muted-2)", marginTop: 10 }}>Corroborated gaps gain confidence; <b style={{ color: "var(--g-hi)" }}>contradicted</b> ones are held for review before spend; extended ones are net-new, routed to framework. Matched gaps are tagged in the table.</div>
    </div>
  );
}

function TriBanner({ dir, count, extendNames, onClear }: { dir: string; count: number; extendNames: string[]; onClear: () => void }) {
  const isExt = dir === "Extends";
  const bg = dir === "Contradicts" ? "#f7e4de" : isExt ? "var(--brass-050)" : "#e3efe8";
  const bd = dir === "Contradicts" ? "#e8b7a6" : isExt ? "var(--brass-200)" : "#bfe0cd";
  return (
    <div className="card" style={{ marginBottom: 12, background: bg, borderColor: bd, display: "flex", alignItems: "center", gap: 12, padding: "12px 16px", flexWrap: "wrap" }}>
      <span className={`tag ${DIRCLS[dir]}`} style={{ flex: "0 0 auto" }}>Focus groups: {dir}</span>
      <div style={{ fontSize: 12.5, color: "#33403a" }}>
        {isExt
          ? <><b>Extends findings are net-new needs</b> — surfaced only in focus groups, not measured as gaps this cycle, so most don&apos;t appear below. They&apos;re routed to framework review{extendNames.length ? <>: <b>{extendNames.join(", ")}</b></> : ""}.</>
          : dir === "Corroborates"
            ? <>Showing the <b>{count}</b> gap{count === 1 ? "" : "s"} the focus groups <b>confirmed</b> — confidence raised.</>
            : <>Showing the <b>{count}</b> gap{count === 1 ? "" : "s"} the focus groups <b>contradicted</b> — held for review before it drives spend.</>}
      </div>
      <button className="btn ghost" style={{ marginLeft: "auto", padding: "6px 12px", whiteSpace: "nowrap" }} onClick={onClear}>Clear filter ✕</button>
    </div>
  );
}

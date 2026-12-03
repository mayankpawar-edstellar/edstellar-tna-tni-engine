"use client";
import { DefaultedBadge } from "@/components/tni/Defaulted";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Icon } from "@/components/Icon";
import { AnchorNote, GapValue, GapLegend } from "@/components/common/GapUi";
import { gapBand } from "@/lib/rules";
import { CURRENCIES } from "@/lib/constants";
import { REPORT_SECTIONS } from "@/components/tna/sections";
import type { ReportModel } from "@/lib/analysis/report";
import type { Plan306090 } from "@/lib/ai/tna-narrative";
import { useT, useIntlTag } from "@/components/i18n/I18nProvider";
import { tx } from "@/lib/i18n/config";

export interface TnaClientData {
  model: ReportModel;
  cycle: string;
  aiConfigured: boolean; aiManual: boolean; canGenerate: boolean; canEdit: boolean; isHrHead: boolean;
}

const ENGINE = "Edstellar TNA/TNI Engine";
const DIRCLS: Record<string, string> = { Corroborates: "corrob", Contradicts: "contra", Extends: "extend" };
const critStyle = (c: string): React.CSSProperties => (c !== "C1" ? { background: "#eef1ee", borderColor: "#dde3de", color: "#5c6b64" } : {});
const money = (n: number, code: string, tag: string) => { const c = CURRENCIES[code] ?? CURRENCIES.INR; return c.symbol + Math.round(n).toLocaleString(tag === "en-GB" ? c.locale : tag); };
const fmtDateIn = (s: string | null, tag: string) => (s ? new Date(s + "T00:00:00Z").toLocaleDateString(tag, { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }) : "—");

// ---------------------------------------------------------------- in-place editors (Save / Cancel)
function EditBtn({ onClick }: { onClick: () => void }) {
  const t = useT();
  return <button className="btn ghost noprint" style={{ padding: "3px 10px", fontSize: 11.5 }} onClick={onClick}>{t("Edit")}</button>;
}
function SaveCancel({ busy, onSave, onCancel }: { busy: boolean; onSave: () => void; onCancel: () => void }) {
  const t = useT();
  return (
    <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
      <button className="btn" style={{ padding: "5px 14px" }} disabled={busy} onClick={onSave}>{busy ? t("Saving…") : t("Save")}</button>
      <button className="btn ghost" style={{ padding: "5px 14px" }} disabled={busy} onClick={onCancel}>{t("Cancel")}</button>
    </div>
  );
}

function EditText({ value, canEdit, onSave, rows = 5 }: { value: string; canEdit: boolean; onSave: (v: string) => Promise<boolean>; rows?: number }) {
  const [edit, setEdit] = useState(false);
  const [v, setV] = useState(value);
  const [busy, setBusy] = useState(false);
  if (edit) return (
    <div className="noprint">
      <textarea className="redit" rows={rows} value={v} onChange={(e) => setV(e.target.value)} />
      <SaveCancel busy={busy} onSave={async () => { setBusy(true); const ok = await onSave(v); setBusy(false); if (ok) setEdit(false); }} onCancel={() => { setV(value); setEdit(false); }} />
    </div>
  );
  return (
    <div style={{ position: "relative" }}>
      {value.split(/\n\n+/).map((p, i) => <p key={i}>{p}</p>)}
      {canEdit && <div style={{ textAlign: "right", marginTop: -4 }}><EditBtn onClick={() => { setV(value); setEdit(true); }} /></div>}
    </div>
  );
}

/** Numbered list (findings / recommendations / risks), edited one item per line. */
function EditList({ items, canEdit, onSave, max, kind }: { items: string[]; canEdit: boolean; onSave: (v: string[]) => Promise<boolean>; max?: number; kind: "finding" | "rec" | "plain" }) {
  const t = useT();
  const [edit, setEdit] = useState(false);
  const [v, setV] = useState(items.join("\n"));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  if (edit) return (
    <div className="noprint">
      <div style={{ fontSize: 11.5, color: "var(--muted)", marginBottom: 4 }}>{max ? t("One item per line · up to {max}.", { max }) : t("One item per line.")}</div>
      <textarea className="redit" rows={Math.max(4, items.length + 1)} value={v} onChange={(e) => setV(e.target.value)} />
      {err && <div className="login-error" style={{ marginTop: 6 }}>{err}</div>}
      <SaveCancel busy={busy} onSave={async () => {
        const arr = v.split("\n").map((s) => s.trim()).filter(Boolean);
        if (max && arr.length > max) { setErr(t("Up to {max} items.", { max })); return; }
        setErr(null); setBusy(true); const ok = await onSave(arr); setBusy(false); if (ok) setEdit(false);
      }} onCancel={() => { setV(items.join("\n")); setErr(null); setEdit(false); }} />
    </div>
  );
  return (
    <div>
      {items.length === 0 ? <p style={{ color: "var(--muted)" }}>{t("None recorded.")}</p> : kind === "plain" ? (
        <div>{items.map((it, i) => <div key={i} className="rfind"><span className="fn">{i + 1}</span><div>{it}</div></div>)}</div>
      ) : items.map((it, i) => (
        <div key={i} className={`rtake ${kind === "rec" ? "rec" : ""}`}><div className="td" style={{ color: "#33403a", paddingRight: 30 }}>{it}</div><span className="rn">{i + 1}</span></div>
      ))}
      {canEdit && <div style={{ textAlign: "right" }}><EditBtn onClick={() => { setV(items.join("\n")); setEdit(true); }} /></div>}
    </div>
  );
}

function EditPlan({ plan, canEdit, onSave }: { plan: Plan306090; canEdit: boolean; onSave: (v: Plan306090) => Promise<boolean> }) {
  const t = useT();
  const [edit, setEdit] = useState(false);
  const [v, setV] = useState(plan);
  const [busy, setBusy] = useState(false);
  const rows: [keyof Plan306090, string][] = [["d30", t("0–30 days")], ["d60", t("30–60 days")], ["d90", t("60–90 days")]];
  return (
    <div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(3,1fr)", gap: 10 }}>
        {rows.map(([k, l]) => (
          <div key={k} style={{ border: "1px solid var(--line)", borderRadius: 10, padding: "12px 14px" }}>
            <div style={{ fontSize: 11, fontWeight: 700, color: "var(--brass)", marginBottom: 6 }}>{l}</div>
            {edit ? <textarea className="redit noprint" rows={4} value={v[k]} onChange={(e) => setV({ ...v, [k]: e.target.value })} /> : <div style={{ fontSize: 12.5, color: "#33403a", lineHeight: 1.5 }}>{plan[k]}</div>}
          </div>
        ))}
      </div>
      {edit ? <SaveCancel busy={busy} onSave={async () => { setBusy(true); const ok = await onSave(v); setBusy(false); if (ok) setEdit(false); }} onCancel={() => { setV(plan); setEdit(false); }} />
        : canEdit && <div style={{ textAlign: "right", marginTop: 6 }}><EditBtn onClick={() => { setV(plan); setEdit(true); }} /></div>}
    </div>
  );
}

function OneLine({ text, canEdit, onSave }: { text: string; canEdit: boolean; onSave: (v: string) => Promise<boolean> }) {
  const t = useT();
  const [edit, setEdit] = useState(false);
  const [v, setV] = useState(text);
  const [busy, setBusy] = useState(false);
  if (edit) return (
    <div className="noprint" style={{ marginBottom: 14 }}>
      <input className="redit" style={{ minHeight: 0 }} value={v} onChange={(e) => setV(e.target.value)} />
      <SaveCancel busy={busy} onSave={async () => { setBusy(true); const ok = await onSave(v); setBusy(false); if (ok) setEdit(false); }} onCancel={() => { setV(text); setEdit(false); }} />
    </div>
  );
  return (
    <div className="rsummary" style={{ display: "flex", gap: 8, alignItems: "flex-start" }}>
      <div style={{ flex: 1 }}><b style={{ fontStyle: "normal", color: "var(--brass)" }}>{t("In one line:")}</b> {text}</div>
      {canEdit && <EditBtn onClick={() => { setV(text); setEdit(true); }} />}
    </div>
  );
}

function Bars({ rows, color = "var(--pine)" }: { rows: { k: string; n: number }[]; color?: string }) {
  const max = Math.max(1, ...rows.map((r) => r.n));
  return <>{rows.map((r) => <div className="rbar" key={r.k}><span className="rl">{r.k}</span><span className="rt"><i style={{ width: `${(r.n / max) * 100}%`, background: color }} /></span><span className="rv">{r.n}</span></div>)}</>;
}
function GapBars({ rows }: { rows: { k: string; gap: number }[] }) {
  return <>{rows.map((r) => <div className="rbar" key={r.k}><span className="rl">{r.k}</span><span className="rt"><i style={{ width: `${Math.min(100, (r.gap / 3) * 100)}%`, background: gapBand(r.gap).color }} /></span><span className="rv"><GapValue gap={r.gap} /></span></div>)}</>;
}
function MetaRow({ l, v }: { l: string; v: React.ReactNode }) {
  return <tr><th style={{ width: 210 }}>{l}</th><td>{v}</td></tr>;
}

// ---------------------------------------------------------------- report
export function TnaClient({ data }: { data: TnaClientData }) {
  const router = useRouter();
  const t = useT();
  const tag = useIntlTag();
  const fmtDate = (s: string | null) => fmtDateIn(s, tag);
  const m = data.model;
  const [narr, setNarr] = useState(m.narrative);
  const [excluded, setExcluded] = useState<string[]>(m.excluded);
  // Re-sync after a server refresh (generate / lock / unlock).
  useEffect(() => { setNarr(m.narrative); setExcluded(m.excluded); }, [m.narrative, m.excluded]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [unlocking, setUnlocking] = useState(false);
  const [reason, setReason] = useState("");
  const locked = m.cover.status === "Approved";
  const canEdit = data.canEdit && !locked; // after lock no Edit controls show
  const footer = t("Confidential · {engine} · {client} · {cycle}", { engine: ENGINE, client: m.cover.client, cycle: data.cycle || t("current cycle") });

  async function post(body: unknown): Promise<boolean> {
    setErr(null);
    const res = await fetch("/api/tna", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) { setErr(d.error || t("Failed")); return false; }
    return true;
  }
  const saveBlock = (block: string, value: unknown, section?: string) => post({ action: "saveBlock", block, value, section });
  const save = <K extends keyof typeof narr>(key: K, block: string) => async (v: (typeof narr)[K]) => { const ok = await saveBlock(block, v); if (ok) setNarr((n) => ({ ...n, [key]: v })); return ok; };
  const saveOne = (id: string) => async (v: string) => { const ok = await saveBlock("oneLiner", v, id); if (ok) setNarr((n) => ({ ...n, oneLiners: { ...n.oneLiners, [id]: v } })); return ok; };

  async function act(body: unknown) { setBusy(true); const ok = await post(body); setBusy(false); if (ok) { setUnlocking(false); setReason(""); router.refresh(); } return ok; }
  async function toggleSection(id: string) {
    const next = excluded.includes(id) ? excluded.filter((x) => x !== id) : [...excluded, id];
    const prev = excluded;
    setExcluded(next);
    if (!(await post({ action: "setSections", excluded: next }))) setExcluded(prev);
  }

  const included = REPORT_SECTIONS.filter((s) => !excluded.includes(s.id));
  const num = new Map(included.map((s, i) => [s.id, i + 1])); // sequential after exclusions

  const body = (id: string): React.ReactNode => {
    switch (id) {
      case "cover": return (
        <>
          <table className="rtable"><tbody>
            <MetaRow l={t("Prepared for")} v={<>{m.cover.client}{m.cover.region ? ` · ${m.cover.region}` : ""}</>} />
            <MetaRow l={t("Prepared by")} v={m.cover.preparedBy} />
            <MetaRow l={t("Cycle")} v={<>{m.cover.cycleName || "—"} · {fmtDate(m.cover.cycleStart)} – {fmtDate(m.cover.cycleEnd)}</>} />
            <MetaRow l={t("Locked framework version")} v={m.cover.frameworkVersion ?? t("Not locked")} />
            <MetaRow l={t("Employees in scope")} v={m.cover.employeesInScope.toLocaleString(tag)} />
            <MetaRow l={t("Report status")} v={<span className={`rlockchip ${locked ? "locked" : "draft"}`}>{t(m.cover.status)} · {m.cover.version}</span>} />
            <MetaRow l={t("Approved by")} v={m.cover.approvedByName ? `${m.cover.approvedByName} · ${fmtDate(m.cover.approvedAt)}` : t("Pending HR Head approval")} />
            <MetaRow l={t("Data cut-off and validity")} v={<>{t("Data cut-off {date}", { date: fmtDate(m.cover.dataCutoff) })}{m.cover.validUntil ? ` · ${t("valid for the cycle, until {date}", { date: fmtDate(m.cover.validUntil) })}` : ""}</>} />
            <MetaRow l={t("Reviewers / approvers")} v={<>{t("{names} (review)", { names: m.cover.reviewers.join(", ") || t("Programme Admin") })} · {t("{names} (approval)", { names: m.cover.approvers.join(", ") || t("HR Head") })}</>} />
            <MetaRow l={t("Sponsor / owner / contact")} v={[m.cover.sponsor, m.cover.owner, m.cover.contact].map((x) => x || "—").join(" · ")} />
            <MetaRow l={t("Reporting currency")} v={m.cover.currency} />
          </tbody></table>
          {m.cover.history.length > 0 && <>
            <div style={{ fontSize: 12, fontWeight: 700, color: "var(--muted)", margin: "12px 0 4px" }}>{t("Version history")}</div>
            <table className="rtable"><thead><tr><th>{t("Date")}</th><th>{t("Action")}</th><th>{t("By")}</th><th>{t("Reason")}</th></tr></thead>
              <tbody>{m.cover.history.map((h, i) => <tr key={i}><td>{fmtDate(h.at)}</td><td>{h.action}</td><td>{h.who}</td><td>{h.reason || "—"}</td></tr>)}</tbody></table>
          </>}
          <p style={{ fontSize: 11.5, color: "var(--muted)", marginTop: 10 }}>{t("Confidentiality notice: this report contains cohort-level capability findings for {client}. It is confidential to the client and Edstellar and must not be shared outside the named reviewers and approvers. Focus-group findings are never attributed to individuals.", { client: m.cover.client })}</p>
        </>
      );
      case "exec": return (
        <>
          <div className="rkpi" style={{ gridTemplateColumns: "repeat(3,1fr)" }}>
            <div className="b"><div className="l">{t("Employees assessed")}</div><div className="v">{m.headline.assessed.toLocaleString(tag)}</div></div>
            <div className="b"><div className="l">{t("Priority programmes")}</div><div className="v">{m.headline.priorityProgrammes}</div></div>
            <div className="b"><div className="l">{t("Average proficiency gap")}</div><div className="v"><GapValue gap={m.headline.avgGap} /></div></div>
          </div>
          <div style={{ marginBottom: 10 }}><AnchorNote anchor={m.anchor} /></div>
          <EditText value={narr.executiveOverview} canEdit={canEdit} onSave={save("executiveOverview", "executiveOverview")} />
          <h4>{t("Top findings")}</h4>
          <EditList items={narr.topFindings} kind="finding" max={5} canEdit={canEdit} onSave={save("topFindings", "topFindings")} />
          <h4>{t("Top recommendations")}</h4>
          <EditList items={narr.topRecommendations} kind="rec" max={5} canEdit={canEdit} onSave={save("topRecommendations", "topRecommendations")} />
        </>
      );
      case "context": return (
        <>
          <table className="rtable"><tbody>
            <MetaRow l={t("Vision")} v={m.context.vision || "—"} />
            <MetaRow l={t("Strategic goals")} v={m.context.goals || "—"} />
            <MetaRow l={t("Transformation priorities")} v={m.context.priorities || "—"} />
            <MetaRow l={t("Applicable standards")} v={m.context.standards.length ? m.context.standards.join(", ") : "—"} />
          </tbody></table>
          <div style={{ marginTop: 10 }}><EditText value={narr.context} rows={3} canEdit={canEdit} onSave={save("context", "context")} /></div>
        </>
      );
      case "method": return (
        <>
          <p><b>{t("Objective.")}</b> {t("Identify and prioritise the skill and competency gaps across the roles in scope, ranked purely by the importance of the gap, and hand the prioritised needs to TNI, the roadmap and the calendar.")}</p>
          <p><b>{t("In scope.")}</b> {t("{departments} departments, {roles} job roles and {levels} job levels.", { departments: m.method.departments, roles: m.method.roles, levels: m.method.levels })} <b>{t("Out of scope:")}</b> {t("maturity indices, benchmarking, forecasting and workforce demographics.")}{m.method.excluded ? ` ${t("{n} employee record(s) are excluded from assessment until a missing required value is fixed.", { n: m.method.excluded })}` : ""}</p>
          <table className="rtable"><thead><tr><th>{t("Department")}</th><th>{t("Employees")}</th><th>{t("Job roles")}</th></tr></thead>
            <tbody>{m.method.scope.map((s) => <tr key={s.dept}><td>{s.dept}</td><td>{s.n}</td><td>{s.roles.join(", ") || "—"}</td></tr>)}</tbody></table>
          <p style={{ marginTop: 10 }}><b>{t("Data sources and quality.")}</b> {t("{self} self-assessments and {manager} manager assessments ({rate}% of employees in scope assessed); {groups} focus groups producing {themes} confirmed themes.", { self: m.method.selfResponses, manager: m.method.managerResponses, rate: m.method.responseRate, groups: m.method.focusGroups, themes: m.method.themes })}</p>
          <p><b>{t("Gap formula.")}</b> {m.method.formula}. {t("Priority = gap × criticality weight × headcount.")}</p>
          <p style={{ fontSize: 12, color: "var(--muted)" }}>{t("Data-quality disclaimer: ratings are perceptions anchored on the manager view; items below 60% response coverage are low confidence and do not drive spend.")}</p>
        </>
      );
      case "workforce": return (
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "4px 26px" }}>
          {([[t("By department"), m.workforce.byDept], [t("By job level"), m.workforce.byLevel], [t("By business unit"), m.workforce.byBU], [t("By location"), m.workforce.byLocation], [t("By role"), m.workforce.byRole], [t("By team"), m.workforce.byTeam]] as [string, { k: string; n: number }[]][])
            .filter(([, rows]) => rows.length > 1 || (rows[0] && rows[0].k !== "Unassigned"))
            .map(([l, rows]) => <div key={l}><h4 style={{ marginTop: 10 }}>{l}</h4><Bars rows={rows.slice(0, 10)} /></div>)}
        </div>
      );
      case "roles": return (
        <table className="rtable"><thead><tr><th>{t("Role")}</th><th>{t("Department")}</th><th>{t("Level")}</th><th>{t("Headcount")}</th><th>{t("Skills")}</th><th>{t("C1 skills")}</th><th>{t("Role criticality")}</th></tr></thead>
          <tbody>{m.roles.map((r) => <tr key={r.title}><td><b>{r.title}</b></td><td>{r.department || "—"}</td><td>{r.level}</td><td>{r.headcount}</td><td>{r.skills}</td><td>{r.c1}</td><td><span className="crit" style={critStyle(r.criticality)}>{r.criticality}</span></td></tr>)}</tbody></table>
      );
      case "skillsfw": return (
        <>
          <table className="rtable"><thead><tr><th>{t("Domain")}</th><th>{t("Skills")}</th><th>{t("Critical (C1)")}</th></tr></thead>
            <tbody>{m.skillsFw.byDomain.map((d) => <tr key={d.domain}><td>{d.domain}</td><td>{d.n}</td><td>{d.c1}</td></tr>)}</tbody></table>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 26 }}>
            <div><h4>{t("By criticality")}</h4><Bars rows={m.skillsFw.byCrit} /></div>
            <div><h4>{t("Required-level distribution")}</h4><Bars rows={m.skillsFw.reqDist} color="var(--brass)" /></div>
          </div>
        </>
      );
      case "compfw": return (
        <>
          <p>{t("{total} competencies — {critical} critical (C1) and {standard} standard.", { total: m.compFw.total, critical: m.compFw.critical, standard: m.compFw.standard })}</p>
          <table className="rtable"><thead><tr><th>{t("Competency")}</th><th>{t("Category")}</th><th>{t("Criticality")}</th><th>{t("Required level")}</th></tr></thead>
            <tbody>{m.compFw.list.map((c) => <tr key={c.name}><td>{c.name}</td><td>{c.category || "—"}</td><td><span className="crit" style={critStyle(c.criticality)}>{c.criticality}</span></td><td>L{c.required}</td></tr>)}</tbody></table>
        </>
      );
      case "skillgap": {
        const sg = m.skillGap;
        return (
          <>
            <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center", marginBottom: 8 }}><AnchorNote anchor={m.anchor} /><GapLegend /></div>
            {sg.departments.length > 0 && sg.domains.length > 0 ? (
              <div style={{ overflowX: "auto" }}>
                <div className="rheat" style={{ gridTemplateColumns: `140px repeat(${sg.domains.length}, minmax(60px,1fr))` }}>
                  <div />
                  {sg.domains.map((d) => <div key={d} style={{ fontSize: 10.5, fontWeight: 700, color: "var(--muted)", textAlign: "center" }}>{d}</div>)}
                  {sg.departments.map((dep) => [
                    <div key={dep} style={{ fontSize: 11.5, fontWeight: 600, display: "flex", alignItems: "center" }}>{dep}</div>,
                    ...sg.domains.map((d) => { const v = sg.cells[`${dep}|${d}`]; const b = gapBand(v); return <div key={dep + d} className="hc" style={v == null ? { background: "#f3f5f3", color: "var(--muted-2)" } : { background: b.bg, color: b.color }} title={v == null ? t("No ratings") : `${v.toFixed(1)} · ${t(b.label)}`}>{v == null ? "·" : v.toFixed(1)}</div>; }),
                  ])}
                </div>
              </div>
            ) : <p style={{ color: "var(--muted)" }}>{t("No skill gap records yet.")}</p>}
            <div className="rcallout"><div className="cv">{m.perception.split.over}%</div><div className="ct"><b>{t("Perception split:")}</b> {t("{aligned}% aligned · {over}% over-confident · {under}% under-confident (|Δ| ≥ 0.3).", { aligned: m.perception.split.aligned, over: m.perception.split.over, under: m.perception.split.under })}</div></div>
            <div className="rcallout"><div className="cv">{sg.contradictedHeld}</div><div className="ct"><b>{sg.contradictedHeld === 1 ? t("Contradicted gap held") : t("Contradicted gaps held")}</b> {t("out of training — the focus groups found a process or tooling cause, routed as non-training interventions.")}</div></div>
            <h4>{t("Gap by domain (0–3)")}</h4>
            <GapBars rows={sg.domainGap.map((d) => ({ k: d.domain, gap: d.gap }))} />
            {sg.top.length > 0 && <>
              <h4>{t("Largest skill gaps")}</h4>
              <table className="rtable"><thead><tr><th>{t("Skill")}</th><th>{t("Domain")}</th><th>{t("Crit.")}</th><th>{t("Gap")}</th><th>{t("People with a gap")}</th></tr></thead>
                <tbody>{sg.top.map((row) => <tr key={row.name}><td>{row.name}</td><td>{row.domain || "—"}</td><td><span className="crit" style={critStyle(row.criticality)}>{row.criticality}</span></td><td><GapValue gap={row.gap} cell /></td><td>{row.headcount}</td></tr>)}</tbody></table>
            </>}
          </>
        );
      }
      case "compgap": return m.compGap.length === 0 ? <p style={{ color: "var(--muted)" }}>{t("No competency ratings yet.")}</p> : (
        <>
          <div style={{ marginBottom: 8 }}><AnchorNote anchor={m.anchor} /></div>
          <table className="rtable"><thead><tr><th>{t("Competency")}</th><th>{t("Crit.")}</th><th>{t("Required (avg)")}</th><th>{t("Current (avg)")}</th><th>{t("Gap")}</th><th>{t("People with a gap")}</th></tr></thead>
            <tbody>{m.compGap.map((c) => <tr key={c.name}><td>{c.name}</td><td><span className="crit" style={critStyle(c.criticality)}>{c.criticality}</span></td><td>{c.avgRequired.toFixed(1)}</td><td>{c.avgCurrent.toFixed(1)}</td><td><GapValue gap={c.gap} cell /></td><td>{c.headcount}</td></tr>)}</tbody></table>
        </>
      );
      case "perception": return (
        <>
          <div className="rkpi" style={{ gridTemplateColumns: "repeat(3,1fr)" }}>
            <div className="b"><div className="l">{t("Aligned")}</div><div className="v">{m.perception.split.aligned}%</div></div>
            <div className="b"><div className="l">{t("Over-confident (self above manager)")}</div><div className="v">{m.perception.split.over}%</div></div>
            <div className="b"><div className="l">{t("Under-confident (self below manager)")}</div><div className="v">{m.perception.split.under}%</div></div>
          </div>
          <p>{t("A data-quality and self-awareness signal measured against the manager's original rating — not a training need, and never part of the ranking.")}</p>
          {m.perception.rows.length === 0 ? <p style={{ color: "var(--muted)" }}>{t("No item diverges by 0.3 or more.")}</p> : (
            <table className="rtable"><thead><tr><th>{t("Item")}</th><th>{t("Avg self")}</th><th>{t("Avg manager")}</th><th>Δ</th><th>{t("Direction")}</th><th>{t("Implication")}</th></tr></thead>
              <tbody>{m.perception.rows.map((p) => <tr key={p.name}><td><b>{p.name}</b></td><td>{p.avgSelf.toFixed(1)}</td><td>{p.avgManager.toFixed(1)}</td><td style={{ fontWeight: 700, color: p.delta > 0 ? "var(--g-hi)" : "var(--brass)" }}>{p.delta > 0 ? "+" : ""}{p.delta.toFixed(1)}</td><td>{t(p.direction)}</td><td>{t(p.implication)}</td></tr>)}</tbody></table>
          )}
        </>
      );
      case "triangulation": return (
        <>
          <div className="rkpi" style={{ gridTemplateColumns: "repeat(3,1fr)" }}>
            {([tx("Corroborates"), tx("Contradicts"), tx("Extends")] as const).map((v) => <div className="b" key={v}><div className="l">{t(v)}</div><div className="v">{m.triangulation.counts[v] ?? 0}</div></div>)}
          </div>
          {m.triangulation.rows.length === 0 ? <p style={{ color: "var(--muted)" }}>{t("No confirmed focus-group themes yet.")}</p> : (
            <table className="rtable"><thead><tr><th>{t("Theme")}</th><th>{t("Survey finding tested")}</th><th>{t("Verdict")}</th><th>{t("Root cause")}</th><th>{t("Implication")}</th></tr></thead>
              <tbody>{m.triangulation.rows.map((row, i) => <tr key={i}><td><b>{row.theme}</b></td><td>{row.finding}</td><td><span className={`tag ${DIRCLS[row.verdict] ?? ""}`}>{t(row.verdict)}</span></td><td>{row.rootCause}</td><td>{t(row.implication)}</td></tr>)}</tbody></table>
          )}
        </>
      );
      case "netnew": return m.netNew.length === 0 ? <p style={{ color: "var(--muted)" }}>{t("No net-new needs surfaced in the focus groups.")}</p> : (
        <>
          <p>{t("Needs the focus groups raised that the survey never measured — surfaced observations pending the framework amendment, not a forecast.")}</p>
          <table className="rtable"><thead><tr><th>{t("Need")}</th><th>{t("Domain")}</th><th>{t("What the groups said")}</th><th>{t("Audience")}</th></tr></thead>
            <tbody>{m.netNew.map((n, i) => <tr key={i}><td><b>{n.name}</b></td><td>{n.domain || "—"}</td><td>{n.finding || "—"}</td><td>{n.audience}</td></tr>)}</tbody></table>
        </>
      );
      case "nontraining": return m.nonTraining.length === 0 ? <p style={{ color: "var(--muted)" }}>{t("No contradicted gaps — nothing routed to non-training.")}</p> : (
        <table className="rtable"><thead><tr><th>{t("Item")}</th><th>{t("Root cause")}</th><th>{t("Recommended action")}</th><th>{t("Route")}</th></tr></thead>
          <tbody>{m.nonTraining.map((n) => <tr key={n.themeId}><td><b>{n.name}</b></td><td>{n.rootCause}</td><td>{t(n.recommendedAction)}</td><td>{t(n.route)}</td></tr>)}</tbody></table>
      );
      case "needs": return (
        <>
          <p>{m.needs.source === "tni" ? t("TNI programme demand items ranked by gap × criticality × headcount.") : t("Ranked needs (TNI programmes not yet generated) by gap × criticality × headcount.")} {t("Contradicted gaps are held out; the perception gap never enters the ranking.")}</p>
          <table className="rtable"><thead><tr><th>#</th><th>{t("Programme")}</th><th>{t("Headcount")}</th><th>{t("Criticality")}</th><th>{t("Priority band")}</th></tr></thead>
            <tbody>{m.needs.rows.slice(0, 25).map((r) => <tr key={r.rank}><td style={{ fontWeight: 700, color: "var(--muted)" }}>{r.rank}</td><td><b>{r.name}</b>{r.domain && <div style={{ fontSize: 10.5, color: "var(--muted-2)" }}>{r.domain}</div>}</td><td>{r.headcount}</td><td><span className="crit" style={critStyle(r.criticality)}>{r.criticality}</span>{r.critDefaulted && <DefaultedBadge what="criticality" style={{ marginLeft: 4 }} />}</td><td><span className={`sev ${r.bandCls}`} style={{ marginLeft: 0 }}>{t(r.band)}</span></td></tr>)}</tbody></table>
          {m.needs.rows.length > 25 && <p style={{ fontSize: 11.5, color: "var(--muted)" }}>{t("+ {n} further needs in TNI.", { n: m.needs.rows.length - 25 })}</p>}
          <div className="rcallout"><div className="cv">{m.needs.requests.total}</div><div className="ct"><b>{m.needs.requests.items === 1 ? t("employee requests consolidated into {n} demand item", { n: m.needs.requests.items }) : t("employee requests consolidated into {n} demand items", { n: m.needs.requests.items })}</b>{m.needs.requests.folded + m.needs.requests.proposed + m.needs.requests.review + m.needs.requests.idp > 0 && <> — {t("{folded} folded into programmes, {proposed} proposed as programmes, {review} routed to review, {idp} sent to IDPs", { folded: m.needs.requests.folded, proposed: m.needs.requests.proposed, review: m.needs.requests.review, idp: m.needs.requests.idp })}</>}. {t("Requests are a demand signal; they never change gap scores or the ranking.")}</div></div>
        </>
      );
      case "investment": return !m.investment ? <p style={{ color: "var(--muted)" }}>{t("No TNI programmes to cost yet.")}</p> : (
        <>
          <div className="rkpi">
            <div className="b"><div className="l">{t("Indicative budget")}</div><div className="v">{money(m.investment.budget, m.investment.currency, tag)}</div></div>
            <div className="b"><div className="l">{t("Per-employee rate")}</div><div className="v">{money(m.investment.perEmployee, m.investment.currency, tag)}</div></div>
            <div className="b"><div className="l">{t("Programmes funded")}</div><div className="v">{m.investment.funded} <small style={{ fontSize: 13, color: "var(--muted-2)" }}>{t("of {n}", { n: m.investment.programmes })}</small></div></div>
            <div className="b"><div className="l">{t("Learners funded")}</div><div className="v">{m.investment.headcount.toLocaleString(tag)}</div></div>
          </div>
          <p>{t("Indicative budget = per-employee rate × headcount across the funded programmes, in {currency}. Priority focus:", { currency: m.cover.currency })} <b>{t(m.investment.focus)}</b>; {t("{share}% of the budget goes to critical (C1) programmes.", { share: m.investment.c1Share })}</p>
        </>
      );
      case "roadmap": return (
        <>
          {m.roadmap.length > 0 && (
            <div style={{ display: "grid", gridTemplateColumns: "repeat(4,1fr)", gap: 8, marginBottom: 14 }}>
              {m.roadmap.map((q) => (
                <div key={q.key} style={{ border: "1px solid var(--line)", borderRadius: 10, padding: "10px 12px", background: q.blocked ? "#faf3f1" : "#fff" }}>
                  <div style={{ fontSize: 11, fontWeight: 700, color: q.blocked ? "var(--g-hi)" : "var(--pine)" }}>{q.label}</div>
                  {q.blocked ? <div style={{ fontSize: 11.5, color: "var(--g-hi)", marginTop: 4 }}>{t("Blocked — {reason}", { reason: q.reason })}</div>
                    : q.progs.length === 0 ? <div style={{ fontSize: 11.5, color: "var(--muted-2)", marginTop: 4 }}>{t("No programmes")}</div>
                    : q.progs.slice(0, 4).map((p) => <div key={p} style={{ fontSize: 11.5, marginTop: 4 }}>{p}</div>)}
                  {q.progs.length > 4 && <div style={{ fontSize: 11, color: "var(--muted)" }}>{t("+{n} more", { n: q.progs.length - 4 })}</div>}
                </div>
              ))}
            </div>
          )}
          <EditPlan plan={narr.plan30_60_90} canEdit={canEdit} onSave={save("plan30_60_90", "plan30_60_90")} />
        </>
      );
      case "risks": return <EditList items={narr.assumptions} kind="plain" canEdit={canEdit} onSave={save("assumptions", "assumptions")} />;
      case "next": return (
        <>
          <EditText value={narr.conclusion} rows={4} canEdit={canEdit} onSave={save("conclusion", "conclusion")} />
          <div className="rtake rec"><div className="th">{t("Hand-off")}</div><div className="td">{t("Approve the roadmap and budget, then hand the locked calendar to delivery.")}</div></div>
        </>
      );
    }
    return null;
  };

  return (
    <>
      <style>{`
        .printfoot{display:none}
        @media print{
          .sidebar,.topbar,.noprint{display:none !important}
          .app,.main,.scroll{display:block !important;height:auto !important;overflow:visible !important;padding:0 !important}
          .report{border:0 !important;max-width:none !important}
          .rsec h3{break-after:avoid}
          .rfoot{display:none !important}
          .tnagrid{display:block !important}
          .printfoot{display:block;position:fixed;bottom:0;left:0;right:0;font-size:9px;color:#666;text-align:center;padding:4px 0;background:#fff}
          @page{margin:16mm 14mm 18mm}
        }
      `}</style>
      <div className="printfoot">{footer}</div>

      <div className="ph noprint">
        <div><h1 className="serif">{t("TNA Report")}</h1><p>{t("Needs ranked purely by the importance of the skills gap — with the perception-gap and triangulation findings.")} {locked ? t("Approved and locked.") : t("Each narrative block is edited in place in Draft.")}</p></div>
        <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
          <span className={`rlockchip ${locked ? "locked" : "draft"}`}>{locked ? t("Approved · {version}", { version: m.cover.version }) : t("Draft · {version}", { version: m.cover.version })}</span>
          {!locked && data.canGenerate && data.aiManual && <span className="chip">{t("AI disabled (Manual)")}</span>}
          {!locked && data.canGenerate && !data.aiManual && <button className="btn ghost" disabled={busy || !data.aiConfigured} onClick={() => act({ action: "generate" })}><Icon name="cpu" size={14} style={{ verticalAlign: -2, marginRight: 5 }} />{busy ? t("Working…") : m.hasSavedNarrative ? t("Regenerate narrative") : t("Generate AI narrative")}</button>}
          <button className="btn ghost" onClick={() => window.print()}><Icon name="file" size={14} style={{ verticalAlign: -2, marginRight: 5 }} />{t("Export PDF")}</button>
          {!locked && data.isHrHead && <button className="btn" disabled={busy} onClick={() => act({ action: "lock" })}>{t("Approve & lock")}</button>}
          {locked && data.isHrHead && <button className="btn ghost" disabled={busy} onClick={() => setUnlocking(true)}>{t("Unlock & revise")}</button>}
        </div>
      </div>
      {err && <div className="login-error noprint" style={{ marginBottom: 12 }}>{err}</div>}
      {!data.isHrHead && !locked && <p className="noprint" style={{ fontSize: 12, color: "var(--muted-2)", marginTop: -8, marginBottom: 12 }}>{t("Only the HR Head can approve & lock the report.")}</p>}
      {unlocking && (
        <div className="card noprint" style={{ marginBottom: 14, borderLeft: "3px solid var(--brass)" }}>
          <h3 style={{ marginBottom: 6 }}>{t("Unlock & revise")}</h3>
          <p style={{ fontSize: 12.5, color: "var(--muted)", margin: "0 0 8px" }}>{t("The report returns to Draft; re-approval issues the next version ({from} → v{to}). A reason is required and is written to the Activity Log.", { from: m.cover.version, to: (parseInt(m.cover.version.replace(/\D/g, ""), 10) || 1) + 1 })}</p>
          <textarea className="redit" rows={3} placeholder={t("Reason for unlocking (required)")} value={reason} onChange={(e) => setReason(e.target.value)} />
          <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
            <button className="btn" disabled={busy || reason.trim().length < 3} onClick={() => act({ action: "unlock", reason })}>{t("Unlock & revise")}</button>
            <button className="btn ghost" disabled={busy} onClick={() => { setUnlocking(false); setReason(""); }}>{t("Cancel")}</button>
          </div>
        </div>
      )}
      {locked && m.cover.approvedByName && <div className="rstatus noprint"><span className="rlockchip locked">{t("Approved & locked")}</span><span style={{ fontSize: 12.5 }}>{m.cover.approvedByName} · {fmtDate(m.cover.approvedAt)} · {m.cover.version}. {t("Narrative and section selection are frozen.")}</span></div>}
      {!locked && m.cover.unlockReason && <div className="rstatus noprint"><span className="rlockchip draft">{t("Under revision")}</span><span style={{ fontSize: 12.5 }}>{t("Unlocked for revision: {reason}", { reason: m.cover.unlockReason })}</span></div>}

      <div className="tnagrid" style={{ display: "grid", gridTemplateColumns: "minmax(0,1fr) 250px", gap: 18, alignItems: "start" }}>
        <div className="report rprint" style={{ maxWidth: "none" }}>
          <div className="rhead">
            <div className="k">{t("TRAINING NEEDS ANALYSIS · CONFIDENTIAL")}</div>
            <h2 className="serif">{m.cover.client}</h2>
            <div style={{ fontSize: 12.5, color: "var(--muted)" }}>{[m.cover.cycleName, `${fmtDate(m.cover.cycleStart)} – ${fmtDate(m.cover.cycleEnd)}`, m.cover.frameworkVersion ? t("Framework {version}", { version: m.cover.frameworkVersion }) : null, `${t(m.cover.status)} ${m.cover.version}`].filter(Boolean).join(" · ")}</div>
            <div className="rtoc" style={{ marginTop: 16 }}>
              <div style={{ fontSize: 11, fontWeight: 700, color: "var(--muted)", letterSpacing: ".05em" }}>{t("CONTENTS")}</div>
              <div className="rtoc-grid">{included.map((s) => <a key={s.id} href={`#sec-${s.id}`}><span className="tn">{num.get(s.id)}</span>{t(s.title)}</a>)}</div>
            </div>
          </div>
          {included.map((s) => (
            <div className="rsec" id={`sec-${s.id}`} key={s.id}>
              <div className="snum">{t("SECTION {n}", { n: num.get(s.id) })}</div>
              <h3>{t(s.title)}</h3>
              <OneLine text={narr.oneLiners[s.id] ?? ""} canEdit={canEdit} onSave={saveOne(s.id)} />
              {body(s.id)}
              <div className="rfoot" style={{ marginTop: 16, fontSize: 10.5, color: "var(--muted-2)", borderTop: "1px solid var(--line-2)", paddingTop: 6 }}>{footer}</div>
            </div>
          ))}
        </div>

        <div className="card noprint" style={{ position: "sticky", top: 0 }}>
          <div className="cardhead"><h3>{t("Sections to include")}</h3><span className="chip">{t("{n} of {total}", { n: included.length, total: REPORT_SECTIONS.length })}</span></div>
          <p style={{ fontSize: 11.5, color: "var(--muted)", margin: "0 0 8px" }}>{t("Exclusions apply to the body, the contents and every export.")}{locked ? ` ${t("Frozen while the report is locked.")}` : ""}</p>
          {REPORT_SECTIONS.map((s) => {
            const on = !excluded.includes(s.id);
            return (
              <label key={s.id} style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12.5, padding: "5px 0", borderBottom: "1px solid var(--line-2)", cursor: s.mandatory || !canEdit ? "default" : "pointer", color: on ? "var(--ink)" : "var(--muted-2)" }}>
                <input type="checkbox" checked={on} disabled={!!s.mandatory || !canEdit} onChange={() => toggleSection(s.id)} />
                <span style={{ flex: 1 }}>{t(s.title)}</span>
                {s.mandatory && <span style={{ fontSize: 10, fontWeight: 700, color: "var(--muted)" }}>{t("Mandatory")}</span>}
              </label>
            );
          })}
        </div>
      </div>
    </>
  );
}

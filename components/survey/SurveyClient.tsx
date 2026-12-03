"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import type { SurveyAnalysis } from "@/lib/analysis/survey-analysis";
import { gapBand } from "@/lib/rules";
import { AnchorNote, GapValue, CoverageFlag } from "@/components/common/GapUi";
import { ScaleLegend, ScaleRow, ScaleReferenceCard } from "@/components/survey/Scale";
import { skillQuestion } from "@/lib/survey/questions";
import { useT, useIntlTag } from "@/components/i18n/I18nProvider";
import { tx } from "@/lib/i18n/config";

/** Domain gap bars sit on a fixed 0–3 axis (BRD §6.5, v2.1) so cycles and views compare. */
const DOMAIN_AXIS_MAX = 3;

export interface SurveyRole {
  title: string;
  type: string | null;
  skills: { name: string; requiredLevel: number }[];
  competencies: { name: string; requiredLevel: number; statements: string[] }[];
}

export interface SurveyData {
  analysis: SurveyAnalysis | null;
  frameworkVersion: string;
  status: "none" | "draft" | "live" | "closed";
  canConfigure: boolean; // Programme Admin: set counts, generate, deploy
  canLock: boolean; // HR Head: validate & lock / unlock the instrument
  qPerSkill: number;
  qPerComp: number;
  generated: boolean;
  instrumentLocked: boolean;
  lockedByName: string | null;
  lockedAt: string | null;
  opensAt: string | null; // display
  closesAt: string | null; // display
  opensAtIso: string | null; // yyyy-mm-dd for the date inputs
  closesAtIso: string | null;
  daysRemaining: number | null;
  selfEnabled: boolean;
  managerEnabled: boolean;
  reminderEveryDays: number;
  lastReminderAt: string | null;
  canAgenda: boolean; // Programme Admin / HR Head: take the agenda to focus groups
  focusGroups: boolean; // focus groups in this cycle (Organisation Setup → Cycle design)
  empCount: number;
  consented: number;
  managerCount: number;
  roles: SurveyRole[];
}

const AGREE = [tx("Rarely"), tx("Sometimes"), tx("Often"), tx("Consistently")];
const DEV_FORMATS = [tx("Classroom"), tx("On-the-job"), tx("Self-paced"), tx("Coaching")];
const sel: React.CSSProperties = { fontFamily: "inherit", fontSize: 13, padding: "6px 10px", border: "1px solid var(--line)", borderRadius: 8, background: "#fff", cursor: "pointer" };
const critStyle = (c: string): React.CSSProperties | undefined => (c !== "C1" ? { background: "#eef1ee", borderColor: "#dde3de", color: "#5c6b64" } : undefined);

export function SurveyClient({ data }: { data: SurveyData }) {
  const [tab, setTab] = useState<"configure" | "track" | "analysis">(data.status === "live" || data.status === "closed" ? "track" : "configure");
  const live = data.status === "live";
  const t = useT();
  return (
    <>
      <div className="ph">
        <div><h1 className="serif">{t("Survey")}</h1><p>{t("Auto-built from the locked framework: each person is asked only about the skills mapped to their role, rated against the required level.")}</p></div>
        {live && <span className="livebadge"><span style={{ background: "var(--g-ok)", width: 7, height: 7, borderRadius: "50%" }} />{t("Live")}{data.daysRemaining != null && " · " + (data.daysRemaining === 1 ? t("1 day remaining") : t("{n} days remaining", { n: data.daysRemaining }))}</span>}
        {data.status === "closed" && <span className="chip">{t("Closed")}</span>}
      </div>
      <div className="tabs">
        <button className={tab === "configure" ? "on" : ""} onClick={() => setTab("configure")}>{t("Configure & deploy")}</button>
        <button className={tab === "track" ? "on" : ""} onClick={() => setTab("track")}>{t("Track completion")}</button>
        <button className={tab === "analysis" ? "on" : ""} onClick={() => setTab("analysis")}>{t("Survey analysis")}</button>
      </div>
      {tab === "configure" ? <Configure data={data} onTrack={() => setTab("track")} /> : tab === "track" ? <Track data={data} /> : <Analysis data={data} />}
    </>
  );
}

function Analysis({ data }: { data: SurveyData }) {
  const router = useRouter();
  const t = useT();
  const tag = useIntlTag();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [sentAt, setSentAt] = useState<string | null>(data.analysis?.agendaSentAt ?? null);
  const a = data.analysis;
  if (!a || !a.hasData) {
    return <div className="card" style={{ textAlign: "center", padding: "44px 20px" }}><div className="serif" style={{ fontSize: 20, fontWeight: 600, marginBottom: 6 }}>{t("No findings yet")}</div><p style={{ color: "var(--muted)", fontSize: 13 }}>{t("Once the survey has submitted responses, the first read and the focus-group agenda appear here.")}</p></div>;
  }
  const sec = (n: React.ReactNode, top = 4) => <div style={{ fontSize: 11, fontWeight: 700, color: "var(--muted)", textTransform: "uppercase", letterSpacing: ".05em", margin: `${top}px 0 8px` }}>{n}</div>;
  const q = a.quality;
  const big = (v: React.ReactNode, lab: string, color?: string) => (
    <div style={{ textAlign: "center" }}><div className="serif" style={{ fontSize: 22, fontWeight: 600, color }}>{v}</div><div style={{ fontSize: 10.5, color: "var(--muted)" }}>{lab}</div></div>
  );
  const topDoms = a.headline.domainGap.slice(0, 2).map((d) => d.domain);

  async function takeAgenda() {
    if (!data.canAgenda) { setErr(t("Only the Programme Admin or HR Head can hand the agenda to the focus groups.")); return; }
    setBusy(true); setErr(null);
    try {
      const res = await fetch("/api/survey/agenda", { method: "POST" });
      const d = await res.json().catch(() => ({} as { error?: string; agendaSentAt?: string }));
      if (!res.ok) { setErr(d.error || t("Request failed (HTTP {status}).", { status: res.status })); return; }
      setSentAt(d.agendaSentAt ?? new Date().toISOString());
      router.push("/fgd");
    } catch { setErr(t("Network error — please try again.")); }
    finally { setBusy(false); }
  }

  return (
    <>
      <div className="anchornote"><div><b>{data.status === "closed" ? t("Survey closed — the first read.") : t("Survey live — an early read.")}</b> {data.focusGroups ? t("Where the numbers stand now, and the short list of questions the focus groups will answer. Full modelling comes later in Gap Analysis.") : t("Where the numbers stand now. Full modelling comes later in Gap Analysis.")}</div></div>

      {sec(t("1 · Where we stand"))}
      <div className="grid" data-cols style={{ gridTemplateColumns: "repeat(4,1fr)", marginBottom: 10 }}>
        <div className="kpi"><div className="lab">{t("Employees responded")}</div><div className="val">{q.selfPct}<small>%</small></div><div style={{ fontSize: 11, color: "var(--muted)", marginTop: 3 }}>{t("self-rated")}</div></div>
        <div className="kpi"><div className="lab">{t("Managers responded")}</div><div className="val">{q.mgrPct}<small>%</small></div><div style={{ fontSize: 11, color: "var(--muted)", marginTop: 3 }}>{q.mgrPct < q.selfPct ? t("a little thinner") : t("rated their reports")}</div></div>
        <div className="kpi"><div className="lab">{t("Departments well-covered")}</div><div className="val">{q.deptsWellCovered}<small> {t("of {n}", { n: q.deptsTotal })}</small></div><div style={{ fontSize: 11, color: "var(--muted)", marginTop: 3 }}>{t("≥ 70% responded")}</div></div>
        <div className="kpi"><div className="lab">{t("Perception gap")}</div><div className="val">{q.perceptionPct}<small>%</small></div><div style={{ fontSize: 11, color: "var(--muted)", marginTop: 3 }}>{t("of employees rate themselves above their manager ({n} of {total})", { n: q.perceptionEmployees, total: q.pairedEmployees })}</div></div>
      </div>
      {q.coverage.length > 0 && (
        <details style={{ margin: "0 0 4px", fontSize: 12 }}>
          <summary style={{ cursor: "pointer", color: "var(--muted)" }}>{t("Coverage by department")}{q.lowCoverageDepts.length > 0 && <> — <b style={{ color: "var(--g-hi)" }}>{t("{n} below 60%", { n: q.lowCoverageDepts.length })}</b>{t(", low-confidence (do not drive spend)")}</>}</summary>
          <div className="card pad0" style={{ marginTop: 8 }}>
            <table><thead><tr><th>{t("Department")}</th><th>{t("Responded")}</th><th>{t("Coverage")}</th><th>{t("Confidence")}</th></tr></thead>
              <tbody>{q.coverage.map((c) => (
                <tr key={c.department}><td style={{ fontWeight: 600 }}>{c.department}</td><td>{t("{n} of {total}", { n: c.responded, total: c.n })}</td><td><CoverageFlag pct={c.pct} /></td>
                  <td style={{ fontSize: 12, color: "var(--muted)" }}>{c.lowConfidence ? t("Low-confidence — findings do not drive spend") : c.wellCovered ? t("Well-covered") : t("Usable, below the 70% target")}</td></tr>
              ))}</tbody></table>
          </div>
        </details>
      )}

      {sec(t("2 · What the survey found"), 16)}
      <div className="card" style={{ marginBottom: 12, borderLeft: "3px solid var(--pine)", display: "flex", alignItems: "center", gap: 14, flexWrap: "wrap" }}>
        <div style={{ fontSize: 13.5, color: "#33403a", flex: 1, minWidth: 240 }}>
          {a.headline.materialGaps <= Math.max(3, Math.min(8, a.topGaps.length))
            ? <><b>{t("Gaps are narrow & deep, not broad")}</b>{topDoms.length ? <> {t("— concentrated in {domains}.", { domains: topDoms.join(t(" and ")) })}</> : "."}</>
            : <><b>{t("Gaps are broad")}</b>{topDoms.length ? <> {t("— largest in {domains}.", { domains: topDoms.join(t(" and ")) })}</> : "."}</>}
          {" "}{a.headline.c1Count > 0 ? (a.headline.c1Count === 1 ? t("1 critical (C1) item carry a gap.") : t("{n} critical (C1) items carry a gap.", { n: a.headline.c1Count })) : t("No critical (C1) item carries a gap.")} {t("Ratings show where the gap is — the focus groups test why.")}
          <div style={{ marginTop: 6 }}><AnchorNote anchor={a.anchor} /></div>
        </div>
        <div style={{ display: "flex", gap: 18 }}>
          {big(<GapValue gap={a.headline.avgGap} />, t("avg gap"))}
          {big(a.headline.materialGaps, t("material gaps"))}
          {big(a.headline.c1Count, t("C1 gaps"), "var(--g-hi)")}
        </div>
      </div>
      <div style={{ fontSize: 11.5, color: "var(--muted)", margin: "-4px 0 18px", padding: "0 2px" }}><b style={{ color: "#33403a" }}>{t("Material gap")}</b> {t("= a shortfall big enough to act on: required level minus current level of")} <b>{t("0.8 of a level or more")}</b> {t("(0.7 is not material). Smaller gaps usually close with practice, not formal training.")} <b style={{ color: "#33403a" }}>C1</b> {t("marks the most business-critical skills and competencies.")}</div>
      <div className="grid" data-cols style={{ gridTemplateColumns: "1fr 1.3fr", marginBottom: 18, alignItems: "start" }}>
        <div className="card" style={{ marginBottom: 0 }}><div className="cardhead"><h3>{t("Where the gap sits")}</h3><span className="chip">{t("by domain · 0–3 scale")}</span></div>
          <div className="hbars">{a.headline.domainGap.length === 0 ? <div style={{ color: "var(--muted)", fontSize: 12.5 }}>{t("No domain gaps yet.")}</div> : a.headline.domainGap.map((d) => (
            <div className="hbar-row" key={d.domain}><span className="hbar-lab">{d.domain}</span><div className="hbar-track"><i style={{ width: `${Math.min(100, (d.gap / DOMAIN_AXIS_MAX) * 100)}%`, background: gapBand(d.gap).color }} /></div><span className="hbar-val"><GapValue gap={d.gap} /></span></div>
          ))}</div>
          <div style={{ display: "flex", justifyContent: "space-between", fontSize: 10.5, color: "var(--muted-2)", marginTop: 6 }}><span>0</span><span>1</span><span>2</span><span>3</span></div>
        </div>
        <div className="card pad0" style={{ marginBottom: 0 }}>
          <div style={{ padding: "16px 18px 4px" }}><div className="cardhead" style={{ margin: 0 }}><h3>{t("Top flagged gaps")}</h3><span className="chip">{t("top {n}", { n: a.topGaps.length })}</span></div></div>
          <table><thead><tr><th>{t("Skill / competency")}</th><th>{t("Gap")}</th><th>{t("Crit")}</th><th>{t("People")}</th><th>{t("Department")}</th></tr></thead>
            <tbody>{a.topGaps.map((r) => (
              <tr key={r.itemType + r.itemKey}>
                <td style={{ fontWeight: 600 }}>{r.name}<div style={{ fontSize: 11, color: "var(--muted)", fontWeight: 400 }}>{r.domain || t("competency")}</div></td>
                <td><GapValue gap={r.gap} cell /></td>
                <td><span className="crit" style={critStyle(r.criticality)}>{r.criticality}</span></td>
                <td>{r.headcount}</td>
                <td style={{ fontSize: 12 }}>{r.department}{r.departmentCount > 1 && <span style={{ color: "var(--muted-2)" }}> +{r.departmentCount - 1}</span>}</td>
              </tr>
            ))}</tbody></table>
          <div style={{ padding: "11px 18px", fontSize: 11, color: "var(--muted-2)", borderTop: "1px solid var(--line)" }}>{t("Ranked by aggregate priority = gap × criticality weight × people affected (§2.4). Full model in")} <span style={{ color: "var(--pine)", fontWeight: 600, cursor: "pointer" }} onClick={() => router.push("/gaps")}>{t("Gap Analysis ›")}</span></div>
        </div>
      </div>

      {!data.focusGroups ? (
        <div className="card" style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
          <span style={{ fontSize: 12.5, color: "var(--muted)" }}>{t("Focus groups are not part of this cycle, so there is no focus-group agenda.")} {data.status === "closed" ? t("Consolidation is open.") : t("Consolidation opens when the survey closes.")}</span>
          <button className="btn" onClick={() => router.push("/consolidation")}>{t("Go to Consolidation ›")}</button>
        </div>
      ) : (<>
      {sec(<>{t("3 · Take these to the focus groups")} <span style={{ color: "var(--brass)" }}>{t("— FGD agenda")}</span></>)}
      <div className="card">
        <p style={{ fontSize: 12.5, color: "#33403a", margin: "-4px 0 14px" }}><b>{t("The survey shows the gap; only the room shows the cause.")}</b> {t("Each card below is one question a facilitator takes into a focus group — framed to separate a capability gap (training) from a non-training cause.")}</p>
        <div className="grid" data-cols style={{ gridTemplateColumns: "1fr 1fr", gap: 12 }}>{a.probe.map((x, i) => (
          <div key={i} style={{ border: "1px solid var(--line)", borderRadius: 10, padding: "13px 15px", background: "#fff", display: "flex", flexDirection: "column" }}>
            <div style={{ display: "flex", gap: 9, alignItems: "flex-start", marginBottom: 10 }}>
              <span style={{ width: 22, height: 22, borderRadius: "50%", background: "var(--pine)", color: "#fff", display: "grid", placeItems: "center", fontWeight: 700, fontSize: 11, flex: "0 0 22px", marginTop: 1 }}>{i + 1}</span>
              <div style={{ fontSize: 13, fontWeight: 600, color: "#33403a", lineHeight: 1.35, flex: 1 }}>{t(x.question)}</div>
            </div>
            <div style={{ fontSize: 10.5, color: "var(--muted)", fontWeight: 700, textTransform: "uppercase", letterSpacing: ".04em", marginBottom: 5 }}>{t("Source finding")}</div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 6, alignItems: "center", marginTop: "auto" }}>
              <span className="pill">{x.item}</span>
              <span className="chip">{t("gap")} <GapValue gap={x.gap} /></span>
              <span className="crit" style={critStyle(x.criticality)}>{x.criticality}</span>
              <span className="chip">{t("{n} people", { n: x.headcount })}</span>
            </div>
            <div style={{ fontSize: 10.5, color: "var(--brass)", fontWeight: 700, marginTop: 9, textTransform: "uppercase", letterSpacing: ".04em" }}>{t("Why this one · {reason}", { reason: t(x.reason) })}</div>
          </div>
        ))}</div>
        {err && <div className="login-error" style={{ marginTop: 12 }}>{err}</div>}
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginTop: 16, flexWrap: "wrap", gap: 10 }}>
          <span style={{ fontSize: 11.5, color: "var(--muted-2)" }}>{t("Coverage caveats above apply to every finding.")}{sentAt && <> {t("Agenda sent to focus groups {date}.", { date: new Date(sentAt).toLocaleDateString(tag, { day: "numeric", month: "short" }) })}</>}</span>
          <button className="btn" disabled={busy || !data.canAgenda} title={data.canAgenda ? undefined : t("Programme Admin or HR Head")} onClick={takeAgenda}>{busy ? t("Sending…") : t("Take agenda to focus groups ›")}</button>
        </div>
      </div>
      </>)}
    </>
  );
}

function Configure({ data, onTrack }: { data: SurveyData; onTrack: () => void }) {
  const router = useRouter();
  const t = useT();
  const [previewRole, setPreviewRole] = useState(data.roles[0]?.title ?? "");
  const [previewMode, setPreviewMode] = useState<"respondent" | "admin">("respondent");
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const live = data.status === "live";
  const closed = data.status === "closed";
  const locked = data.instrumentLocked;
  const generated = data.generated || locked || live;
  const qs = data.qPerSkill, qc = data.qPerComp;
  const hasWindow = !!(data.opensAtIso && data.closesAtIso);

  const calc = (r: SurveyRole) => {
    const s = r.skills.length, c = r.competencies.length;
    return { s, c, sq: s * qs, cq: c * qc, tot: s * qs + c * qc };
  };
  const totals = data.roles.map((r) => calc(r).tot).filter((n) => n > 0);
  const avg = totals.length ? Math.round(totals.reduce((x, y) => x + y, 0) / totals.length) : 0;
  const lo = totals.length ? Math.min(...totals) : 0;
  const hi = totals.length ? Math.max(...totals) : 0;
  const role = data.roles.find((r) => r.title === previewRole) ?? data.roles[0];
  const me = role ? calc(role) : null;
  const admin = previewMode === "admin";

  async function post(url: string, body: unknown, key: string) {
    setBusy(key); setErr(null);
    try {
      const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const d = await res.json().catch(() => ({} as { error?: string }));
      if (!res.ok) { setErr(d.error || t("Request failed (HTTP {status}).", { status: res.status })); return false; }
      router.refresh();
      return true;
    } catch { setErr(t("Network error — please try again.")); return false; }
    finally { setBusy(null); }
  }
  const setQ = (which: "qPerSkill" | "qPerComp", v: number) => {
    if (!data.canConfigure) { setErr(t("Only the Programme Admin can change the question counts.")); return; }
    void post("/api/survey", { [which]: v }, which);
  };
  const generate = () => {
    if (!data.canConfigure) { setErr(t("Only the Programme Admin can generate the survey questions.")); return; }
    void post("/api/survey", { action: "generate" }, "generate");
  };
  const toggleLock = () => {
    if (!data.canLock) { setErr(t("Only the HR Head can validate and lock the instrument (separation of duties). Sign in as the HR Head to approve it.")); return; }
    void post("/api/survey/lock", { action: locked ? "unlock" : "lock" }, "lock");
  };
  async function deploy() {
    if (live) { onTrack(); return; }
    if (!data.canConfigure) { setErr(t("Only the Programme Admin can deploy the survey.")); return; }
    if (await post("/api/survey/deploy", {}, "deploy")) onTrack();
  }

  const qSelect = (which: "qPerSkill" | "qPerComp", val: number, max: number) =>
    locked || closed ? <span className="chip">{val}</span> : (
      <select value={val} disabled={busy !== null || !data.canConfigure} onChange={(e) => setQ(which, +e.target.value)} style={sel}>
        {Array.from({ length: max }, (_, i) => i + 1).map((n) => <option key={n} value={n}>{n}</option>)}
      </select>
    );

  return (
    <>
      <div className="card" style={{ marginBottom: 16 }}>
        <div className="cardhead"><h3>{t("Instrument & question count")}</h3><span className="chip">{t("auto-generated from Framework {version}", { version: data.frameworkVersion })}</span></div>
        <p style={{ color: "var(--muted)", fontSize: 12.5, margin: "-6px 0 12px" }}>{t("You do not write the questions themselves — but you set how many each mapped skill and each competency asks. The whole table recalculates as you change them.")}</p>
        <div style={{ display: "flex", gap: 12, flexWrap: "wrap", marginBottom: 14 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 14px", border: "1px solid var(--line)", borderRadius: 10, background: "var(--paper)" }}>
            <div><div style={{ fontSize: 12.5, fontWeight: 600 }}>{t("Questions per skill")}</div><div style={{ fontSize: 11, color: "var(--muted)" }}>{t("proficiency ratings each")}</div></div>
            {qSelect("qPerSkill", qs, 5)}
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 14px", border: "1px solid var(--line)", borderRadius: 10, background: "var(--paper)" }}>
            <div><div style={{ fontSize: 12.5, fontWeight: 600 }}>{t("Questions per competency")}</div><div style={{ fontSize: 11, color: "var(--muted)" }}>{t("behavioural statements each")}</div></div>
            {qSelect("qPerComp", qc, 8)}
          </div>
          {locked || closed
            ? <div style={{ display: "flex", alignItems: "center", fontSize: 11.5, color: "var(--muted)" }}>{closed ? t("The survey window has closed.") : t("Locked by HR Head — unlock below to change.")}</div>
            : <button className="btn" style={{ alignSelf: "stretch" }} disabled={busy !== null} onClick={generate}>{busy === "generate" ? t("Generating…") : generated ? t("Regenerate questions") : t("Generate survey questions")}</button>}
        </div>
        {generated ? (
          <>
            <div className="card pad0" style={{ border: "1px solid var(--line)" }}>
              <table>
                <thead><tr><th>{t("Role")}</th><th>{t("Type")}</th><th>{t("Skills")}</th><th>{t("Skill Qs")}</th><th>{t("Competencies")}</th><th>{t("Comp Qs")}</th><th>{t("Total questions")}</th></tr></thead>
                <tbody>
                  {data.roles.map((r) => {
                    const x = calc(r); const on = r.title === role?.title;
                    return (
                      <tr key={r.title} style={on ? { background: "var(--pine-050)", cursor: "pointer" } : { cursor: "pointer" }} onClick={() => setPreviewRole(r.title)}>
                        <td style={{ fontWeight: 600 }}>{r.title}</td><td style={{ color: "var(--muted)", fontSize: 12.5 }}>{r.type || "—"}</td>
                        <td>{x.s}</td><td>{x.s} × {qs} = {x.sq}</td><td>{x.c}</td><td>{x.c} × {qc} = {x.cq}</td>
                        <td style={{ fontWeight: 700, color: on ? "var(--pine)" : "var(--ink)" }}>{x.tot}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div style={{ display: "flex", gap: 24, marginTop: 14, flexWrap: "wrap" }}>
              <div><div style={{ fontSize: 12.5, color: "var(--muted)" }}>{t("Typical employee")}</div><div className="serif" style={{ fontSize: 24, fontWeight: 600 }}>{t("~{n} questions", { n: avg })}</div></div>
              <div><div style={{ fontSize: 12.5, color: "var(--muted)" }}>{t("Range across roles")}</div><div className="serif" style={{ fontSize: 24, fontWeight: 600 }}>{lo}–{hi}</div></div>
              <div><div style={{ fontSize: 12.5, color: "var(--muted)" }}>{t("Same instrument again for")}</div><div className="serif" style={{ fontSize: 24, fontWeight: 600 }}>{t("the manager")}</div></div>
            </div>
          </>
        ) : (
          <div style={{ textAlign: "center", padding: "30px 20px", border: "1px dashed var(--line)", borderRadius: 11, background: "var(--paper)" }}>
            <div className="serif" style={{ fontSize: 17, fontWeight: 600, marginBottom: 5 }}>{t("Questions not generated yet")}</div>
            <div style={{ fontSize: 12.5, color: "var(--muted)", maxWidth: 460, margin: "0 auto" }}>{t("Set the questions per skill and per competency above, then use")} <b>{t("Generate survey questions")}</b>{t(". The per-role question counts and the full survey will appear.")}</div>
          </div>
        )}
      </div>

      {err && <div className="login-error" style={{ marginBottom: 16 }}>{err}</div>}

      {generated && role && me && (
        <>
          <div className="card" style={{ marginBottom: 16 }}>
            <div className="cardhead"><h3>{t("The survey, by role")}</h3>
              <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                <select value={role.title} onChange={(e) => setPreviewRole(e.target.value)} style={{ ...sel, fontSize: 12.5 }}>{data.roles.map((r) => <option key={r.title}>{r.title}</option>)}</select>
                <span className={`chip ${locked ? "" : "brass"}`}>{locked ? t("Locked by HR Head") : t("Draft · awaiting HR Head")}</span>
              </div>
            </div>
            <p style={{ color: "var(--muted)", fontSize: 12.5, margin: "-6px 0 12px" }}>{t("Generated automatically from the locked framework for")} <b>{role.title}</b> — <b>{t("{n} questions", { n: me.tot })}</b> {t("({skills} skills, {comps} competencies). This is the actual instrument: switch between what the respondent sees and the admin check of the required level behind each item.", { skills: me.s, comps: me.c })}</p>
            <div style={{ display: "flex", alignItems: "flex-start", gap: 10, padding: "12px 14px", background: "var(--pine-050)", border: "1px solid var(--pine-200)", borderRadius: 10, marginBottom: 14 }}>
              <span style={{ width: 22, height: 22, borderRadius: "50%", background: "var(--pine)", color: "#fff", display: "grid", placeItems: "center", flex: "0 0 22px", fontWeight: 700, fontSize: 12, marginTop: 1 }}>2</span>
              <div style={{ fontSize: 12.5, color: "#33403a" }}><b>{t("One instrument, two raters.")}</b> {t("The same questionnaire goes to the employee (as a self-assessment) and to their line manager (rating that same person). Comparing the two ratings is what surfaces perception gaps in the analysis.")}</div>
            </div>
            <div className="toggle" style={{ marginBottom: 12 }}>
              <button className={!admin ? "on" : ""} onClick={() => setPreviewMode("respondent")}>{t("Respondent view")}</button>
              <button className={admin ? "on" : ""} onClick={() => setPreviewMode("admin")}>{t("Admin view (required levels)")}</button>
            </div>
            <p style={{ color: "var(--muted)", fontSize: 12.5, margin: "0 0 12px" }}>
              {admin
                ? <><b>{t("Admin view.")}</b> {t("Shows the required level for each item (from the framework) so you can sanity-check the mapping — the respondent never sees this.")}</>
                : <><b>{t("Respondent view.")}</b> {t("Exactly what the employee and the manager see: neutral options, nothing pre-selected, required level hidden.")}</>}
            </p>
            {me.tot === 0 ? (
              <div style={{ fontSize: 12.5, color: "var(--muted)", padding: 16 }}>{t("“{role}” has no mapped skills or competencies in the framework, so it has no questions.", { role: role.title })}</div>
            ) : (
              <div className="pv">
                <div className="pv-head"><div className="who">{t("{role} · self & manager · {n} questions each", { role: role.title, n: me.tot })}</div><div className="q">{t("Rate honestly against each item")}</div></div>
                <div style={{ padding: "8px 2px 4px" }}><ScaleLegend /></div>
                <div className="pv-sec"><span className="lab">{t("Skills")}</span><span className="ct">{t("{n} skills · {q} questions", { n: me.s, q: me.sq })}</span></div>
                {role.skills.map((s) => (
                  <div className="pv-item" key={s.name}>
                    <div className="sk">{s.name}</div>
                    {admin && <div className="rq adminline">{t("Required for this role: L{level} · admin only, hidden from respondent", { level: s.requiredLevel })}</div>}
                    {Array.from({ length: qs }, (_, i) => (
                      <div className="pv-rate" key={i}><div className="pv-stmt">{qs > 1 ? `${i + 1}. ` : ""}{skillQuestion(s.name, i, { self: true }, t)}</div>
                        <ScaleRow mark={admin ? s.requiredLevel : undefined} />
                      </div>
                    ))}
                  </div>
                ))}
                <div className="pv-sec"><span className="lab">{t("Competencies")}</span><span className="ct">{t("{n} competencies · {q} questions", { n: me.c, q: me.cq })}</span></div>
                {role.competencies.map((c) => (
                  <div className="pv-item" key={c.name}>
                    <div className="sk">{c.name}</div>
                    <div className="rq">{qc > 1 ? t("Rated through {n} behavioural statements (Rarely 1 · Sometimes 2 · Often 3 · Consistently 4); the level is their mean, rounded to the nearest half-step", { n: qc }) : t("Rated through 1 behavioural statement (Rarely 1 · Sometimes 2 · Often 3 · Consistently 4); the level is their mean, rounded to the nearest half-step")}</div>
                    {admin && <div className="rq adminline">{t("Required for this role: L{level} · admin only", { level: c.requiredLevel })}</div>}
                    {c.statements.map((st, i) => <div key={i}><div className="pv-stmt">{i + 1}. {st}</div><div className="pv-scale">{AGREE.map((o) => <div key={o} className="pv-opt">{t(o)}</div>)}</div></div>)}
                  </div>
                ))}
                <div className="pv-sec"><span className="lab">{t("Development requests")}</span><span className="ct">{t("optional")}</span></div>
                <div className="pv-item">
                  <div className="sk">{t("Is there training you'd like that isn't covered above?")}</div>
                  <div className="rq">{t("Self-nominated — what, why (optional) and preferred format. Visible to the employee's manager; consolidated across everyone.")}</div>
                  <div style={{ marginTop: 9, display: "grid", gap: 7 }}>
                    <input placeholder={t("What: training or skill you'd like to develop")} readOnly style={{ fontFamily: "inherit", fontSize: 12.5, padding: "8px 10px", border: "1px solid var(--line)", borderRadius: 7, outline: 0 }} />
                    <input placeholder={t("Why (optional): career move, new tool, aspiration")} readOnly style={{ fontFamily: "inherit", fontSize: 12.5, padding: "8px 10px", border: "1px solid var(--line)", borderRadius: 7, outline: 0 }} />
                    <div style={{ display: "flex", gap: 6 }}>{DEV_FORMATS.map((o) => <span key={o} className="pv-opt">{t(o)}</span>)}</div>
                  </div>
                </div>
              </div>
            )}
          </div>

          <ScaleReferenceCard />

          <SurveySettings data={data} />

          <div className="grid" data-cols style={{ gridTemplateColumns: "1fr 1fr", alignItems: "stretch" }}>
            <div className="card" style={{ marginBottom: 0, border: `1px solid ${locked ? "var(--pine-200)" : "var(--line-2)"}`, background: locked ? "var(--pine-050)" : "#fff", display: "flex", flexDirection: "column" }}>
              <div className="cardhead"><h3>{t("1 · Validation — HR Head")}</h3><span className={`chip ${locked ? "" : "brass"}`}>{locked ? t("Locked") : t("Pending")}</span></div>
              <p style={{ color: "var(--muted)", fontSize: 12.5, margin: "-4px 0 14px", flex: 1 }}>
                {locked
                  ? <>{data.lockedAt
                      ? t("{name} validated and locked the questionnaires for all roles on {date}.", { name: data.lockedByName ?? t("The HR Head"), date: data.lockedAt })
                      : t("{name} validated and locked the questionnaires for all roles.", { name: data.lockedByName ?? t("The HR Head") })}
                    {" "}{live ? t("Unlocking reopens them for revision and recalls the live survey until it is re-approved.") : t("Unlocking reopens them for revision.")}</>
                  : t("The competent authority — HR Head — reviews the questions for every role above, then validates and locks them. Nothing can be deployed until this is done.")}
              </p>
              {!closed && <button className={`btn ${locked ? "ghost" : ""}`} style={{ width: "100%" }} disabled={busy !== null} onClick={toggleLock}>{busy === "lock" ? t("Saving…") : locked ? t("Unlock instrument") : t("Validate & lock (HR Head)")}</button>}
              {!data.canLock && !closed && <div style={{ fontSize: 11.5, color: "var(--muted-2)", marginTop: 8 }}>{t("Only the HR Head can validate, lock or unlock the instrument.")}</div>}
            </div>
            <div className="card" style={{ marginBottom: 0, display: "flex", flexDirection: "column" }}>
              <div className="cardhead"><h3>{t("2 · Deploy — Admin")}</h3><span className={`chip ${live || closed ? "" : "brass"}`}>{closed ? t("Closed") : live ? t("Live · {n} days remaining", { n: data.daysRemaining ?? "—" }) : locked ? (hasWindow ? t("Ready") : t("Needs a window")) : t("Waiting on lock")}</span></div>
              <p style={{ color: "var(--muted)", fontSize: 12.5, margin: "-4px 0 14px", flex: 1 }}>
                {closed ? t("The survey window has closed — see the Survey analysis tab.")
                  : live ? t("Invites have been sent — the same survey went to {employees} employees and their {managers} managers. Closes {date}.", { employees: data.consented, managers: data.managerCount, date: data.closesAt })
                  : locked && !hasWindow ? t("Set the survey window (open and close dates) above before deploying.")
                  : locked ? t("HR Head has locked the instrument, so you can deploy now. Invites go to {employees} in-scope employees and their {managers} managers.", { employees: data.consented, managers: data.managerCount })
                  : t("Deployment unlocks once HR Head validates and locks the instrument.")}
              </p>
              {!closed && <button className="btn" style={{ width: "100%", ...(!live && (!locked || !hasWindow) ? { opacity: 0.45, cursor: "not-allowed" } : {}) }} disabled={busy !== null || (!live && (!locked || !hasWindow))} onClick={deploy}>{busy === "deploy" ? t("Deploying…") : live ? t("View tracking") : t("Deploy survey")}</button>}
              {!data.canConfigure && !live && !closed && <div style={{ fontSize: 11.5, color: "var(--muted-2)", marginTop: 8 }}>{t("Only the Programme Admin can deploy the survey.")}</div>}
            </div>
          </div>
        </>
      )}
    </>
  );
}

const addDays = (iso: string, n: number) => { const d = new Date(iso + "T00:00:00"); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };
const todayIso = () => new Date().toISOString().slice(0, 10);
const inp: React.CSSProperties = { fontFamily: "inherit", fontSize: 13, padding: "6px 10px", border: "1px solid var(--line)", borderRadius: 8 };

/** Survey configuration (BRD §6.4, v2.1): rating sources, the window (close defaults to open + 21
 *  days) and the reminder cadence (default every 3 days) to non-completers and their manager. */
function SurveySettings({ data }: { data: SurveyData }) {
  const router = useRouter();
  const t = useT();
  const tag = useIntlTag();
  const editable = data.canConfigure && data.status !== "closed";
  const draft = data.status === "draft" || data.status === "none";
  const [opens, setOpens] = useState(data.opensAtIso ?? todayIso());
  const [closes, setCloses] = useState(data.closesAtIso ?? addDays(data.opensAtIso ?? todayIso(), 21));
  const [closesTouched, setClosesTouched] = useState(!!data.closesAtIso);
  const [every, setEvery] = useState(data.reminderEveryDays || 3);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  async function save(key: string, body: Record<string, unknown>, okText: string) {
    setBusy(key); setMsg(null);
    try {
      const res = await fetch("/api/survey", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const d = await res.json().catch(() => ({} as { error?: string }));
      if (!res.ok) { setMsg({ ok: false, text: d.error || t("Request failed (HTTP {status}).", { status: res.status }) }); return; }
      setMsg({ ok: true, text: okText }); router.refresh();
    } catch { setMsg({ ok: false, text: t("Network error — please try again.") }); }
    finally { setBusy(null); }
  }
  const sw = (on: boolean, label: string, field: "selfEnabled" | "managerEnabled") => (
    <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13, cursor: editable && draft ? "pointer" : "default" }}>
      <input type="checkbox" checked={on} disabled={!editable || !draft || busy !== null} onChange={(e) => save(field, { [field]: e.target.checked }, t("Rating sources saved."))} />{label}
    </label>
  );

  return (
    <div className="card" style={{ marginBottom: 16 }}>
      <div className="cardhead"><h3>{t("Configuration — sources, window & reminders")}</h3>{!data.canConfigure && <span className="chip">{t("Programme Admin sets these")}</span>}</div>
      <div className="comp-row" style={{ gridTemplateColumns: "150px 1fr" }}><span className="dn">{t("Rating sources")}</span>
        <div style={{ display: "flex", gap: 18, flexWrap: "wrap", alignItems: "center" }}>
          {sw(data.selfEnabled, t("Self-assessment"), "selfEnabled")}
          {sw(data.managerEnabled, t("Manager rating"), "managerEnabled")}
          <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13, color: "var(--muted-2)" }} title={t("360-degree feedback is out of scope this cycle")}><input type="checkbox" checked={false} disabled readOnly />{t("360-degree")} <span className="chip" style={{ fontSize: 10.5 }}>{t("out of scope this cycle")}</span></label>
        </div>
      </div>
      <div className="comp-row" style={{ gridTemplateColumns: "150px 1fr" }}><span className="dn">{t("Window")}</span>
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center", fontSize: 12.5 }}>
          <label>{t("Opens")} <input type="date" value={opens} disabled={!editable || !draft} style={inp} onChange={(e) => { setOpens(e.target.value); if (!closesTouched && e.target.value) setCloses(addDays(e.target.value, 21)); }} /></label>
          <label>{t("Closes")} <input type="date" value={closes} disabled={!editable} min={opens} style={inp} onChange={(e) => { setCloses(e.target.value); setClosesTouched(true); }} /></label>
          {editable && <button className="btn ghost" style={{ padding: "6px 12px" }} disabled={busy !== null || !opens || !closes} onClick={() => save("window", { opensAt: opens, closesAt: closes + "T23:59:59" }, t("Survey window saved."))}>{busy === "window" ? t("Saving…") : data.closesAtIso ? t("Update window") : t("Save window")}</button>}
          <span style={{ color: "var(--muted)" }}>{data.closesAtIso ? t("Saved: {opens} → {closes}", { opens: data.opensAt, closes: data.closesAt }) : t("Not set — default three weeks (close = open + 21 days). Deploy is blocked until a window is saved.")}</span>
        </div>
      </div>
      <div className="comp-row" style={{ gridTemplateColumns: "150px 1fr" }}><span className="dn">{t("Reminders")}</span>
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center", fontSize: 12.5 }}>
          <label>{t("Every")} <input type="number" min={1} max={14} value={every} disabled={!editable} style={{ ...inp, width: 64 }} onChange={(e) => setEvery(Math.max(1, Math.min(14, Number(e.target.value) || 1)))} /> {t("days")}</label>
          {editable && every !== data.reminderEveryDays && <button className="btn ghost" style={{ padding: "6px 12px" }} disabled={busy !== null} onClick={() => save("every", { reminderEveryDays: every }, t("Reminder cadence saved."))}>{busy === "every" ? t("Saving…") : t("Save cadence")}</button>}
          <span style={{ color: "var(--muted)" }}>{data.lastReminderAt ? t("to non-completers and their manager · last sent {date}", { date: new Date(data.lastReminderAt).toLocaleDateString(tag, { day: "numeric", month: "short" }) }) : t("to non-completers and their manager")}</span>
        </div>
      </div>
      {msg && <div className={msg.ok ? "anchornote" : "login-error"} style={{ marginTop: 10, marginBottom: 0 }}>{msg.ok ? <div>{msg.text}</div> : msg.text}</div>}
    </div>
  );
}

interface TrackTotals {
  selfPct: number; mgrPct: number; selfEnabled: boolean; managerEnabled: boolean; invited: number; managers: number; invitesSent: number;
  daysToClose: number | null; closesAt: string | null; reminderEveryDays: number; lastReminderAt: string | null; status: string;
}

function Track({ data }: { data: SurveyData }) {
  const t = useT();
  const tag = useIntlTag();
  const [mode, setMode] = useState<"self" | "mgr">(data.selfEnabled ? "self" : "mgr");
  const [tr, setTr] = useState<{ byDept: { d: string; n: number; self: number; mgr: number }[]; totals: TrackTotals | null } | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [confirmClose, setConfirmClose] = useState(false);
  const router = useRouter();
  const deployed = data.status === "live" || data.status === "closed";

  const load = () => fetch("/api/survey/tracking").then((r) => r.json()).then(setTr).catch(() => {});
  useEffect(() => { if (deployed) void load(); }, [deployed]);

  if (!deployed) {
    return <div className="card" style={{ textAlign: "center", padding: "48px 20px" }}><div className="serif" style={{ fontSize: 20, fontWeight: 600, marginBottom: 6 }}>{t("Survey not deployed yet")}</div><p style={{ color: "var(--muted)", fontSize: 13 }}>{t("Configure and deploy the survey to start tracking completion.")}</p></div>;
  }
  if (!tr || !tr.totals) return <div className="card">{t("Loading completion…")}</div>;
  const tt = tr.totals;

  async function closeNow() {
    if (!confirmClose) { setConfirmClose(true); return; }
    setBusy(true); setMsg(null);
    try {
      const res = await fetch("/api/survey/close", { method: "POST" });
      const d = await res.json().catch(() => ({} as { error?: string }));
      if (!res.ok) { setMsg({ ok: false, text: d.error || t("Request failed (HTTP {status}).", { status: res.status }) }); return; }
      router.refresh();
    } catch { setMsg({ ok: false, text: t("Network error — please try again.") }); }
    finally { setBusy(false); setConfirmClose(false); }
  }

  async function remind() {
    setBusy(true); setMsg(null);
    try {
      const res = await fetch("/api/survey/remind", { method: "POST" });
      const d = await res.json().catch(() => ({} as { error?: string; employees?: number; managers?: number }));
      if (!res.ok) { setMsg({ ok: false, text: d.error || t("Request failed (HTTP {status}).", { status: res.status }) }); return; }
      const emp = d.employees === 1 ? t("1 non-completer") : t("{n} non-completers", { n: d.employees ?? 0 });
      const mgr = d.managers === 1 ? t("1 manager") : t("{n} managers", { n: d.managers ?? 0 });
      setMsg({ ok: true, text: t("Reminder sent to {employees} and {managers}.", { employees: emp, managers: mgr }) });
      void load();
    } catch { setMsg({ ok: false, text: t("Network error — please try again.") }); }
    finally { setBusy(false); }
  }

  const lastSent = (iso: string) => new Date(iso).toLocaleString(tag, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  // Lowest first for the SELECTED source, so the Programme Admin can chase departments that are behind.
  const rows = [...tr.byDept].sort((a, b) => a[mode] - b[mode] || a.d.localeCompare(b.d));
  return (
    <>
      <div className="grid" data-cols style={{ gridTemplateColumns: "repeat(4,1fr)", marginBottom: 18 }}>
        <div className="kpi"><div className="lab">{t("Self completion")}</div><div className="val">{tt.selfEnabled ? tt.selfPct : "—"}<small>{tt.selfEnabled ? " %" : " " + t("off")}</small></div></div>
        <div className="kpi"><div className="lab">{t("Manager completion")}</div><div className="val">{tt.managerEnabled ? tt.mgrPct : "—"}<small>{tt.managerEnabled ? " %" : " " + t("off")}</small></div></div>
        <div className="kpi"><div className="lab">{t("Invites sent")}</div><div className="val">{tt.invitesSent}<small> · {t("{employees} employees + {managers} managers", { employees: tt.invited, managers: tt.managers })}</small></div></div>
        <div className="kpi"><div className="lab">{t("Days to close")}</div><div className="val" style={tt.status === "closed" ? { fontSize: 22 } : undefined}>{tt.status === "closed" ? t("Closed") : tt.daysToClose ?? "—"}{tt.status !== "closed" && <small> {t("days")}</small>}</div></div>
      </div>
      <div className="card" style={{ marginBottom: 16, display: "flex", alignItems: "center", gap: 14, flexWrap: "wrap" }}>
        <div style={{ flex: 1, minWidth: 240, fontSize: 12.5, color: "#33403a" }}>
          <b>{t("Reminders")}</b> {tt.lastReminderAt
            ? (tt.reminderEveryDays === 1
              ? t("go every 1 day to non-completers and their manager — last sent {date}.", { date: lastSent(tt.lastReminderAt) })
              : t("go every {n} days to non-completers and their manager — last sent {date}.", { n: tt.reminderEveryDays, date: lastSent(tt.lastReminderAt) }))
            : (tt.reminderEveryDays === 1
              ? t("go every 1 day to non-completers and their manager — none sent yet.")
              : t("go every {n} days to non-completers and their manager — none sent yet.", { n: tt.reminderEveryDays }))}
        </div>
        {data.canConfigure && tt.status === "live" && <button className="btn ghost" disabled={busy} onClick={remind}>{busy ? t("Sending…") : t("Send reminder")}</button>}
        {data.canConfigure && tt.status === "live" && <button className={`btn ${confirmClose ? "" : "ghost"}`} disabled={busy} onClick={closeNow} title={t("Close the survey window now — no further responses can be submitted")}>{busy && confirmClose ? t("Closing…") : confirmClose ? t("Confirm — close survey") : t("Close survey now")}</button>}
        {confirmClose && !busy && <button className="btn ghost" onClick={() => setConfirmClose(false)}>{t("Cancel")}</button>}
        {confirmClose && <div style={{ width: "100%", fontSize: 12, color: "var(--muted)" }}>{t("Closing ends the survey window today: nobody can submit or change responses afterwards, and Survey analysis, Consolidation and Gap Analysis unlock.")}</div>}
        {msg && <div className={msg.ok ? "anchornote" : "login-error"} style={{ width: "100%", margin: 0 }}>{msg.ok ? <div>{msg.text}</div> : msg.text}</div>}
      </div>
      <div className="card">
        <div className="cardhead"><h3>{t("Completion by department")}</h3>
          <div className="toggle"><button className={mode === "self" ? "on" : ""} disabled={!tt.selfEnabled} onClick={() => setMode("self")}>{t("Self")}</button><button className={mode === "mgr" ? "on" : ""} disabled={!tt.managerEnabled} onClick={() => setMode("mgr")}>{t("Manager")}</button></div>
        </div>
        <p style={{ color: "var(--muted)", fontSize: 12.5, margin: "-6px 0 14px" }}>{t("Sorted lowest first, so the Programme Admin can chase departments that are behind.")}</p>
        {rows.length === 0 ? <div style={{ color: "var(--muted)", fontSize: 13 }}>{t("No in-scope employees.")}</div> :
          rows.map((r) => (
            <div className="comp-row" key={r.d}><span className="dn">{r.d}</span><div className={`prog ${mode === "mgr" ? "mgr" : ""}`}><i style={{ width: `${r[mode]}%` }} /></div><span className="pct">{r[mode]}%<small> · {r.n}</small></span></div>
          ))}
      </div>
    </>
  );
}

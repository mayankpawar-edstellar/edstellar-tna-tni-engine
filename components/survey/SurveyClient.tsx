"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import type { SurveyAnalysis } from "@/lib/analysis/survey-analysis";
import { gapBand } from "@/lib/rules";
import { AnchorNote, GapValue, CoverageFlag } from "@/components/common/GapUi";
import { ScaleLegend, ScaleRow, ScaleReferenceCard } from "@/components/survey/Scale";
import { skillQuestion } from "@/lib/survey/questions";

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
  empCount: number;
  consented: number;
  managerCount: number;
  roles: SurveyRole[];
}

const AGREE = ["Rarely", "Sometimes", "Often", "Consistently"];
const sel: React.CSSProperties = { fontFamily: "inherit", fontSize: 13, padding: "6px 10px", border: "1px solid var(--line)", borderRadius: 8, background: "#fff", cursor: "pointer" };
const critStyle = (c: string): React.CSSProperties | undefined => (c !== "C1" ? { background: "#eef1ee", borderColor: "#dde3de", color: "#5c6b64" } : undefined);

export function SurveyClient({ data }: { data: SurveyData }) {
  const [tab, setTab] = useState<"configure" | "track" | "analysis">(data.status === "live" || data.status === "closed" ? "track" : "configure");
  const live = data.status === "live";
  return (
    <>
      <div className="ph">
        <div><h1 className="serif">Survey</h1><p>Auto-built from the locked framework: each person is asked only about the skills mapped to their role, rated against the required level.</p></div>
        {live && <span className="livebadge"><span style={{ background: "var(--g-ok)", width: 7, height: 7, borderRadius: "50%" }} />Live{data.daysRemaining != null && ` · ${data.daysRemaining} day${data.daysRemaining === 1 ? "" : "s"} remaining`}</span>}
        {data.status === "closed" && <span className="chip">Closed</span>}
      </div>
      <div className="tabs">
        <button className={tab === "configure" ? "on" : ""} onClick={() => setTab("configure")}>Configure &amp; deploy</button>
        <button className={tab === "track" ? "on" : ""} onClick={() => setTab("track")}>Track completion</button>
        <button className={tab === "analysis" ? "on" : ""} onClick={() => setTab("analysis")}>Survey analysis</button>
      </div>
      {tab === "configure" ? <Configure data={data} onTrack={() => setTab("track")} /> : tab === "track" ? <Track data={data} /> : <Analysis data={data} />}
    </>
  );
}

function Analysis({ data }: { data: SurveyData }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [sentAt, setSentAt] = useState<string | null>(data.analysis?.agendaSentAt ?? null);
  const a = data.analysis;
  if (!a || !a.hasData) {
    return <div className="card" style={{ textAlign: "center", padding: "44px 20px" }}><div className="serif" style={{ fontSize: 20, fontWeight: 600, marginBottom: 6 }}>No findings yet</div><p style={{ color: "var(--muted)", fontSize: 13 }}>Once the survey has submitted responses, the first read and the focus-group agenda appear here.</p></div>;
  }
  const sec = (n: React.ReactNode, top = 4) => <div style={{ fontSize: 11, fontWeight: 700, color: "var(--muted)", textTransform: "uppercase", letterSpacing: ".05em", margin: `${top}px 0 8px` }}>{n}</div>;
  const q = a.quality;
  const big = (v: React.ReactNode, lab: string, color?: string) => (
    <div style={{ textAlign: "center" }}><div className="serif" style={{ fontSize: 22, fontWeight: 600, color }}>{v}</div><div style={{ fontSize: 10.5, color: "var(--muted)" }}>{lab}</div></div>
  );
  const topDoms = a.headline.domainGap.slice(0, 2).map((d) => d.domain);

  async function takeAgenda() {
    if (!data.canAgenda) { setErr("Only the Programme Admin or HR Head can hand the agenda to the focus groups."); return; }
    setBusy(true); setErr(null);
    try {
      const res = await fetch("/api/survey/agenda", { method: "POST" });
      const d = await res.json().catch(() => ({} as { error?: string; agendaSentAt?: string }));
      if (!res.ok) { setErr(d.error || `Request failed (HTTP ${res.status}).`); return; }
      setSentAt(d.agendaSentAt ?? new Date().toISOString());
      router.push("/fgd");
    } catch { setErr("Network error — please try again."); }
    finally { setBusy(false); }
  }

  return (
    <>
      <div className="anchornote"><div><b>{data.status === "closed" ? "Survey closed — the first read." : "Survey live — an early read."}</b> Where the numbers stand now, and the short list of questions the focus groups will answer. Full modelling comes later in Gap Analysis.</div></div>

      {sec("1 · Where we stand")}
      <div className="grid" data-cols style={{ gridTemplateColumns: "repeat(4,1fr)", marginBottom: 10 }}>
        <div className="kpi"><div className="lab">Employees responded</div><div className="val">{q.selfPct}<small>%</small></div><div style={{ fontSize: 11, color: "var(--muted)", marginTop: 3 }}>self-rated</div></div>
        <div className="kpi"><div className="lab">Managers responded</div><div className="val">{q.mgrPct}<small>%</small></div><div style={{ fontSize: 11, color: "var(--muted)", marginTop: 3 }}>{q.mgrPct < q.selfPct ? "a little thinner" : "rated their reports"}</div></div>
        <div className="kpi"><div className="lab">Departments well-covered</div><div className="val">{q.deptsWellCovered}<small> of {q.deptsTotal}</small></div><div style={{ fontSize: 11, color: "var(--muted)", marginTop: 3 }}>≥ 70% responded</div></div>
        <div className="kpi"><div className="lab">Perception gap</div><div className="val">{q.perceptionPct}<small>%</small></div><div style={{ fontSize: 11, color: "var(--muted)", marginTop: 3 }}>of employees rate themselves above their manager ({q.perceptionEmployees} of {q.pairedEmployees})</div></div>
      </div>
      {q.coverage.length > 0 && (
        <details style={{ margin: "0 0 4px", fontSize: 12 }}>
          <summary style={{ cursor: "pointer", color: "var(--muted)" }}>Coverage by department{q.lowCoverageDepts.length > 0 && <> — <b style={{ color: "var(--g-hi)" }}>{q.lowCoverageDepts.length} below 60%</b>, low-confidence (do not drive spend)</>}</summary>
          <div className="card pad0" style={{ marginTop: 8 }}>
            <table><thead><tr><th>Department</th><th>Responded</th><th>Coverage</th><th>Confidence</th></tr></thead>
              <tbody>{q.coverage.map((c) => (
                <tr key={c.department}><td style={{ fontWeight: 600 }}>{c.department}</td><td>{c.responded} of {c.n}</td><td><CoverageFlag pct={c.pct} /></td>
                  <td style={{ fontSize: 12, color: "var(--muted)" }}>{c.lowConfidence ? "Low-confidence — findings do not drive spend" : c.wellCovered ? "Well-covered" : "Usable, below the 70% target"}</td></tr>
              ))}</tbody></table>
          </div>
        </details>
      )}

      {sec("2 · What the survey found", 16)}
      <div className="card" style={{ marginBottom: 12, borderLeft: "3px solid var(--pine)", display: "flex", alignItems: "center", gap: 14, flexWrap: "wrap" }}>
        <div style={{ fontSize: 13.5, color: "#33403a", flex: 1, minWidth: 240 }}>
          {a.headline.materialGaps <= Math.max(3, Math.min(8, a.topGaps.length))
            ? <><b>Gaps are narrow &amp; deep, not broad</b>{topDoms.length ? <> — concentrated in {topDoms.join(" and ")}.</> : "."}</>
            : <><b>Gaps are broad</b>{topDoms.length ? <> — largest in {topDoms.join(" and ")}.</> : "."}</>}
          {" "}{a.headline.c1Count > 0 ? `${a.headline.c1Count} critical (C1) item${a.headline.c1Count === 1 ? "" : "s"} carry a gap.` : "No critical (C1) item carries a gap."} Ratings show where the gap is — the focus groups test why.
          <div style={{ marginTop: 6 }}><AnchorNote anchor={a.anchor} /></div>
        </div>
        <div style={{ display: "flex", gap: 18 }}>
          {big(<GapValue gap={a.headline.avgGap} />, "avg gap")}
          {big(a.headline.materialGaps, "material gaps")}
          {big(a.headline.c1Count, "C1 gaps", "var(--g-hi)")}
        </div>
      </div>
      <div style={{ fontSize: 11.5, color: "var(--muted)", margin: "-4px 0 18px", padding: "0 2px" }}><b style={{ color: "#33403a" }}>Material gap</b> = a shortfall big enough to act on: required level minus current level of <b>0.8 of a level or more</b> (0.7 is not material). Smaller gaps usually close with practice, not formal training. <b style={{ color: "#33403a" }}>C1</b> marks the most business-critical skills and competencies.</div>
      <div className="grid" data-cols style={{ gridTemplateColumns: "1fr 1.3fr", marginBottom: 18, alignItems: "start" }}>
        <div className="card" style={{ marginBottom: 0 }}><div className="cardhead"><h3>Where the gap sits</h3><span className="chip">by domain · 0–3 scale</span></div>
          <div className="hbars">{a.headline.domainGap.length === 0 ? <div style={{ color: "var(--muted)", fontSize: 12.5 }}>No domain gaps yet.</div> : a.headline.domainGap.map((d) => (
            <div className="hbar-row" key={d.domain}><span className="hbar-lab">{d.domain}</span><div className="hbar-track"><i style={{ width: `${Math.min(100, (d.gap / DOMAIN_AXIS_MAX) * 100)}%`, background: gapBand(d.gap).color }} /></div><span className="hbar-val"><GapValue gap={d.gap} /></span></div>
          ))}</div>
          <div style={{ display: "flex", justifyContent: "space-between", fontSize: 10.5, color: "var(--muted-2)", marginTop: 6 }}><span>0</span><span>1</span><span>2</span><span>3</span></div>
        </div>
        <div className="card pad0" style={{ marginBottom: 0 }}>
          <div style={{ padding: "16px 18px 4px" }}><div className="cardhead" style={{ margin: 0 }}><h3>Top flagged gaps</h3><span className="chip">top {a.topGaps.length}</span></div></div>
          <table><thead><tr><th>Skill / competency</th><th>Gap</th><th>Crit</th><th>People</th><th>Department</th></tr></thead>
            <tbody>{a.topGaps.map((r) => (
              <tr key={r.itemType + r.itemKey}>
                <td style={{ fontWeight: 600 }}>{r.name}<div style={{ fontSize: 11, color: "var(--muted)", fontWeight: 400 }}>{r.domain || "competency"}</div></td>
                <td><GapValue gap={r.gap} cell /></td>
                <td><span className="crit" style={critStyle(r.criticality)}>{r.criticality}</span></td>
                <td>{r.headcount}</td>
                <td style={{ fontSize: 12 }}>{r.department}{r.departmentCount > 1 && <span style={{ color: "var(--muted-2)" }}> +{r.departmentCount - 1}</span>}</td>
              </tr>
            ))}</tbody></table>
          <div style={{ padding: "11px 18px", fontSize: 11, color: "var(--muted-2)", borderTop: "1px solid var(--line)" }}>Ranked by aggregate priority = gap × criticality weight × people affected (§2.4). Full model in <span style={{ color: "var(--pine)", fontWeight: 600, cursor: "pointer" }} onClick={() => router.push("/gaps")}>Gap Analysis ›</span></div>
        </div>
      </div>

      {sec(<>3 · Take these to the focus groups <span style={{ color: "var(--brass)" }}>— FGD agenda</span></>)}
      <div className="card">
        <p style={{ fontSize: 12.5, color: "#33403a", margin: "-4px 0 14px" }}><b>The survey shows the gap; only the room shows the cause.</b> Each card below is one question a facilitator takes into a focus group — framed to separate a capability gap (training) from a non-training cause.</p>
        <div className="grid" data-cols style={{ gridTemplateColumns: "1fr 1fr", gap: 12 }}>{a.probe.map((x, i) => (
          <div key={i} style={{ border: "1px solid var(--line)", borderRadius: 10, padding: "13px 15px", background: "#fff", display: "flex", flexDirection: "column" }}>
            <div style={{ display: "flex", gap: 9, alignItems: "flex-start", marginBottom: 10 }}>
              <span style={{ width: 22, height: 22, borderRadius: "50%", background: "var(--pine)", color: "#fff", display: "grid", placeItems: "center", fontWeight: 700, fontSize: 11, flex: "0 0 22px", marginTop: 1 }}>{i + 1}</span>
              <div style={{ fontSize: 13, fontWeight: 600, color: "#33403a", lineHeight: 1.35, flex: 1 }}>{x.question}</div>
            </div>
            <div style={{ fontSize: 10.5, color: "var(--muted)", fontWeight: 700, textTransform: "uppercase", letterSpacing: ".04em", marginBottom: 5 }}>Source finding</div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 6, alignItems: "center", marginTop: "auto" }}>
              <span className="pill">{x.item}</span>
              <span className="chip">gap <GapValue gap={x.gap} /></span>
              <span className="crit" style={critStyle(x.criticality)}>{x.criticality}</span>
              <span className="chip">{x.headcount} people</span>
            </div>
            <div style={{ fontSize: 10.5, color: "var(--brass)", fontWeight: 700, marginTop: 9, textTransform: "uppercase", letterSpacing: ".04em" }}>Why this one · {x.reason}</div>
          </div>
        ))}</div>
        {err && <div className="login-error" style={{ marginTop: 12 }}>{err}</div>}
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginTop: 16, flexWrap: "wrap", gap: 10 }}>
          <span style={{ fontSize: 11.5, color: "var(--muted-2)" }}>Coverage caveats above apply to every finding.{sentAt && <> Agenda sent to focus groups {new Date(sentAt).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}.</>}</span>
          <button className="btn" disabled={busy || !data.canAgenda} title={data.canAgenda ? undefined : "Programme Admin or HR Head"} onClick={takeAgenda}>{busy ? "Sending…" : "Take agenda to focus groups ›"}</button>
        </div>
      </div>
    </>
  );
}

function Configure({ data, onTrack }: { data: SurveyData; onTrack: () => void }) {
  const router = useRouter();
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
  const totals = data.roles.map((r) => calc(r).tot).filter((t) => t > 0);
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
      if (!res.ok) { setErr(d.error || `Request failed (HTTP ${res.status}).`); return false; }
      router.refresh();
      return true;
    } catch { setErr("Network error — please try again."); return false; }
    finally { setBusy(null); }
  }
  const setQ = (which: "qPerSkill" | "qPerComp", v: number) => {
    if (!data.canConfigure) { setErr("Only the Programme Admin can change the question counts."); return; }
    void post("/api/survey", { [which]: v }, which);
  };
  const generate = () => {
    if (!data.canConfigure) { setErr("Only the Programme Admin can generate the survey questions."); return; }
    void post("/api/survey", { action: "generate" }, "generate");
  };
  const toggleLock = () => {
    if (!data.canLock) { setErr("Only the HR Head can validate and lock the instrument (separation of duties). Sign in as the HR Head to approve it."); return; }
    void post("/api/survey/lock", { action: locked ? "unlock" : "lock" }, "lock");
  };
  async function deploy() {
    if (live) { onTrack(); return; }
    if (!data.canConfigure) { setErr("Only the Programme Admin can deploy the survey."); return; }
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
        <div className="cardhead"><h3>Instrument &amp; question count</h3><span className="chip">auto-generated from Framework {data.frameworkVersion}</span></div>
        <p style={{ color: "var(--muted)", fontSize: 12.5, margin: "-6px 0 12px" }}>You do not write the questions themselves — but you set how many each mapped skill and each competency asks. The whole table recalculates as you change them.</p>
        <div style={{ display: "flex", gap: 12, flexWrap: "wrap", marginBottom: 14 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 14px", border: "1px solid var(--line)", borderRadius: 10, background: "var(--paper)" }}>
            <div><div style={{ fontSize: 12.5, fontWeight: 600 }}>Questions per skill</div><div style={{ fontSize: 11, color: "var(--muted)" }}>proficiency ratings each</div></div>
            {qSelect("qPerSkill", qs, 5)}
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 14px", border: "1px solid var(--line)", borderRadius: 10, background: "var(--paper)" }}>
            <div><div style={{ fontSize: 12.5, fontWeight: 600 }}>Questions per competency</div><div style={{ fontSize: 11, color: "var(--muted)" }}>behavioural statements each</div></div>
            {qSelect("qPerComp", qc, 8)}
          </div>
          {locked || closed
            ? <div style={{ display: "flex", alignItems: "center", fontSize: 11.5, color: "var(--muted)" }}>{closed ? "The survey window has closed." : "Locked by HR Head — unlock below to change."}</div>
            : <button className="btn" style={{ alignSelf: "stretch" }} disabled={busy !== null} onClick={generate}>{busy === "generate" ? "Generating…" : generated ? "Regenerate questions" : "Generate survey questions"}</button>}
        </div>
        {generated ? (
          <>
            <div className="card pad0" style={{ border: "1px solid var(--line)" }}>
              <table>
                <thead><tr><th>Role</th><th>Type</th><th>Skills</th><th>Skill Qs</th><th>Competencies</th><th>Comp Qs</th><th>Total questions</th></tr></thead>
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
              <div><div style={{ fontSize: 12.5, color: "var(--muted)" }}>Typical employee</div><div className="serif" style={{ fontSize: 24, fontWeight: 600 }}>~{avg} questions</div></div>
              <div><div style={{ fontSize: 12.5, color: "var(--muted)" }}>Range across roles</div><div className="serif" style={{ fontSize: 24, fontWeight: 600 }}>{lo}–{hi}</div></div>
              <div><div style={{ fontSize: 12.5, color: "var(--muted)" }}>Same instrument again for</div><div className="serif" style={{ fontSize: 24, fontWeight: 600 }}>the manager</div></div>
            </div>
          </>
        ) : (
          <div style={{ textAlign: "center", padding: "30px 20px", border: "1px dashed var(--line)", borderRadius: 11, background: "var(--paper)" }}>
            <div className="serif" style={{ fontSize: 17, fontWeight: 600, marginBottom: 5 }}>Questions not generated yet</div>
            <div style={{ fontSize: 12.5, color: "var(--muted)", maxWidth: 460, margin: "0 auto" }}>Set the questions per skill and per competency above, then use <b>Generate survey questions</b>. The per-role question counts and the full survey will appear.</div>
          </div>
        )}
      </div>

      {err && <div className="login-error" style={{ marginBottom: 16 }}>{err}</div>}

      {generated && role && me && (
        <>
          <div className="card" style={{ marginBottom: 16 }}>
            <div className="cardhead"><h3>The survey, by role</h3>
              <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                <select value={role.title} onChange={(e) => setPreviewRole(e.target.value)} style={{ ...sel, fontSize: 12.5 }}>{data.roles.map((r) => <option key={r.title}>{r.title}</option>)}</select>
                <span className={`chip ${locked ? "" : "brass"}`}>{locked ? "Locked by HR Head" : "Draft · awaiting HR Head"}</span>
              </div>
            </div>
            <p style={{ color: "var(--muted)", fontSize: 12.5, margin: "-6px 0 12px" }}>Generated automatically from the locked framework for <b>{role.title}</b> — <b>{me.tot} questions</b> ({me.s} skills, {me.c} competencies). This is the actual instrument: switch between what the respondent sees and the admin check of the required level behind each item.</p>
            <div style={{ display: "flex", alignItems: "flex-start", gap: 10, padding: "12px 14px", background: "var(--pine-050)", border: "1px solid var(--pine-200)", borderRadius: 10, marginBottom: 14 }}>
              <span style={{ width: 22, height: 22, borderRadius: "50%", background: "var(--pine)", color: "#fff", display: "grid", placeItems: "center", flex: "0 0 22px", fontWeight: 700, fontSize: 12, marginTop: 1 }}>2</span>
              <div style={{ fontSize: 12.5, color: "#33403a" }}><b>One instrument, two raters.</b> The same questionnaire goes to the <b>employee</b> (as a self-assessment) and to their <b>line manager</b> (rating that same person). Comparing the two ratings is what surfaces perception gaps in the analysis.</div>
            </div>
            <div className="toggle" style={{ marginBottom: 12 }}>
              <button className={!admin ? "on" : ""} onClick={() => setPreviewMode("respondent")}>Respondent view</button>
              <button className={admin ? "on" : ""} onClick={() => setPreviewMode("admin")}>Admin view (required levels)</button>
            </div>
            <p style={{ color: "var(--muted)", fontSize: 12.5, margin: "0 0 12px" }}>
              {admin
                ? <><b>Admin view.</b> Shows the required level for each item (from the framework) so you can sanity-check the mapping — the respondent never sees this.</>
                : <><b>Respondent view.</b> Exactly what the employee and the manager see: neutral options, nothing pre-selected, required level hidden.</>}
            </p>
            {me.tot === 0 ? (
              <div style={{ fontSize: 12.5, color: "var(--muted)", padding: 16 }}>“{role.title}” has no mapped skills or competencies in the framework, so it has no questions.</div>
            ) : (
              <div className="pv">
                <div className="pv-head"><div className="who">{role.title} · self &amp; manager · {me.tot} questions each</div><div className="q">Rate honestly against each item</div></div>
                <div style={{ padding: "8px 2px 4px" }}><ScaleLegend /></div>
                <div className="pv-sec"><span className="lab">Skills</span><span className="ct">{me.s} skills · {me.sq} questions</span></div>
                {role.skills.map((s) => (
                  <div className="pv-item" key={s.name}>
                    <div className="sk">{s.name}</div>
                    {admin && <div className="rq adminline">Required for this role: L{s.requiredLevel} · admin only, hidden from respondent</div>}
                    {Array.from({ length: qs }, (_, i) => (
                      <div className="pv-rate" key={i}><div className="pv-stmt">{qs > 1 ? `${i + 1}. ` : ""}{skillQuestion(s.name, i, { self: true })}</div>
                        <ScaleRow mark={admin ? s.requiredLevel : undefined} />
                      </div>
                    ))}
                  </div>
                ))}
                <div className="pv-sec"><span className="lab">Competencies</span><span className="ct">{me.c} competencies · {me.cq} questions</span></div>
                {role.competencies.map((c) => (
                  <div className="pv-item" key={c.name}>
                    <div className="sk">{c.name}</div>
                    <div className="rq">Rated through {qc} behavioural statement{qc > 1 ? "s" : ""} (Rarely 1 · Sometimes 2 · Often 3 · Consistently 4); the level is their mean, rounded to the nearest half-step</div>
                    {admin && <div className="rq adminline">Required for this role: L{c.requiredLevel} · admin only</div>}
                    {c.statements.map((st, i) => <div key={i}><div className="pv-stmt">{i + 1}. {st}</div><div className="pv-scale">{AGREE.map((o) => <div key={o} className="pv-opt">{o}</div>)}</div></div>)}
                  </div>
                ))}
                <div className="pv-sec"><span className="lab">Development requests</span><span className="ct">optional</span></div>
                <div className="pv-item">
                  <div className="sk">Is there training you&apos;d like that isn&apos;t covered above?</div>
                  <div className="rq">Self-nominated — what, why (optional) and preferred format. Visible to the employee&apos;s manager; consolidated across everyone.</div>
                  <div style={{ marginTop: 9, display: "grid", gap: 7 }}>
                    <input placeholder="What: training or skill you'd like to develop" readOnly style={{ fontFamily: "inherit", fontSize: 12.5, padding: "8px 10px", border: "1px solid var(--line)", borderRadius: 7, outline: 0 }} />
                    <input placeholder="Why (optional): career move, new tool, aspiration" readOnly style={{ fontFamily: "inherit", fontSize: 12.5, padding: "8px 10px", border: "1px solid var(--line)", borderRadius: 7, outline: 0 }} />
                    <div style={{ display: "flex", gap: 6 }}>{["Classroom", "On-the-job", "Self-paced", "Coaching"].map((o) => <span key={o} className="pv-opt">{o}</span>)}</div>
                  </div>
                </div>
              </div>
            )}
          </div>

          <ScaleReferenceCard />

          <SurveySettings data={data} />

          <div className="grid" data-cols style={{ gridTemplateColumns: "1fr 1fr", alignItems: "stretch" }}>
            <div className="card" style={{ marginBottom: 0, border: `1px solid ${locked ? "var(--pine-200)" : "var(--line-2)"}`, background: locked ? "var(--pine-050)" : "#fff", display: "flex", flexDirection: "column" }}>
              <div className="cardhead"><h3>1 · Validation — HR Head</h3><span className={`chip ${locked ? "" : "brass"}`}>{locked ? "Locked" : "Pending"}</span></div>
              <p style={{ color: "var(--muted)", fontSize: 12.5, margin: "-4px 0 14px", flex: 1 }}>
                {locked
                  ? `${data.lockedByName ?? "The HR Head"} validated and locked the questionnaires for all roles${data.lockedAt ? ` on ${data.lockedAt}` : ""}. Unlocking reopens them for revision${live ? " and recalls the live survey until it is re-approved" : ""}.`
                  : "The competent authority — HR Head — reviews the questions for every role above, then validates and locks them. Nothing can be deployed until this is done."}
              </p>
              {!closed && <button className={`btn ${locked ? "ghost" : ""}`} style={{ width: "100%" }} disabled={busy !== null} onClick={toggleLock}>{busy === "lock" ? "Saving…" : locked ? "Unlock instrument" : "Validate & lock (HR Head)"}</button>}
              {!data.canLock && !closed && <div style={{ fontSize: 11.5, color: "var(--muted-2)", marginTop: 8 }}>Only the HR Head can validate, lock or unlock the instrument.</div>}
            </div>
            <div className="card" style={{ marginBottom: 0, display: "flex", flexDirection: "column" }}>
              <div className="cardhead"><h3>2 · Deploy — Admin</h3><span className={`chip ${live || closed ? "" : "brass"}`}>{closed ? "Closed" : live ? `Live · ${data.daysRemaining ?? "—"} days remaining` : locked ? (hasWindow ? "Ready" : "Needs a window") : "Waiting on lock"}</span></div>
              <p style={{ color: "var(--muted)", fontSize: 12.5, margin: "-4px 0 14px", flex: 1 }}>
                {closed ? "The survey window has closed — see the Survey analysis tab."
                  : live ? `Invites have been sent — the same survey went to ${data.consented} employees and their ${data.managerCount} managers. Closes ${data.closesAt}.`
                  : locked && !hasWindow ? "Set the survey window (open and close dates) above before deploying."
                  : locked ? `HR Head has locked the instrument, so you can deploy now. Invites go to ${data.consented} in-scope employees and their ${data.managerCount} managers.`
                  : "Deployment unlocks once HR Head validates and locks the instrument."}
              </p>
              {!closed && <button className="btn" style={{ width: "100%", ...(!live && (!locked || !hasWindow) ? { opacity: 0.45, cursor: "not-allowed" } : {}) }} disabled={busy !== null || (!live && (!locked || !hasWindow))} onClick={deploy}>{busy === "deploy" ? "Deploying…" : live ? "View tracking" : "Deploy survey"}</button>}
              {!data.canConfigure && !live && !closed && <div style={{ fontSize: 11.5, color: "var(--muted-2)", marginTop: 8 }}>Only the Programme Admin can deploy the survey.</div>}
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
      if (!res.ok) { setMsg({ ok: false, text: d.error || `Request failed (HTTP ${res.status}).` }); return; }
      setMsg({ ok: true, text: okText }); router.refresh();
    } catch { setMsg({ ok: false, text: "Network error — please try again." }); }
    finally { setBusy(null); }
  }
  const sw = (on: boolean, label: string, field: "selfEnabled" | "managerEnabled") => (
    <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13, cursor: editable && draft ? "pointer" : "default" }}>
      <input type="checkbox" checked={on} disabled={!editable || !draft || busy !== null} onChange={(e) => save(field, { [field]: e.target.checked }, "Rating sources saved.")} />{label}
    </label>
  );

  return (
    <div className="card" style={{ marginBottom: 16 }}>
      <div className="cardhead"><h3>Configuration — sources, window &amp; reminders</h3>{!data.canConfigure && <span className="chip">Programme Admin sets these</span>}</div>
      <div className="comp-row" style={{ gridTemplateColumns: "150px 1fr" }}><span className="dn">Rating sources</span>
        <div style={{ display: "flex", gap: 18, flexWrap: "wrap", alignItems: "center" }}>
          {sw(data.selfEnabled, "Self-assessment", "selfEnabled")}
          {sw(data.managerEnabled, "Manager rating", "managerEnabled")}
          <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13, color: "var(--muted-2)" }} title="360-degree feedback is out of scope this cycle"><input type="checkbox" checked={false} disabled readOnly />360-degree <span className="chip" style={{ fontSize: 10.5 }}>out of scope this cycle</span></label>
        </div>
      </div>
      <div className="comp-row" style={{ gridTemplateColumns: "150px 1fr" }}><span className="dn">Window</span>
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center", fontSize: 12.5 }}>
          <label>Opens <input type="date" value={opens} disabled={!editable || !draft} style={inp} onChange={(e) => { setOpens(e.target.value); if (!closesTouched && e.target.value) setCloses(addDays(e.target.value, 21)); }} /></label>
          <label>Closes <input type="date" value={closes} disabled={!editable} min={opens} style={inp} onChange={(e) => { setCloses(e.target.value); setClosesTouched(true); }} /></label>
          {editable && <button className="btn ghost" style={{ padding: "6px 12px" }} disabled={busy !== null || !opens || !closes} onClick={() => save("window", { opensAt: opens, closesAt: closes + "T23:59:59" }, "Survey window saved.")}>{busy === "window" ? "Saving…" : data.closesAtIso ? "Update window" : "Save window"}</button>}
          <span style={{ color: "var(--muted)" }}>{data.closesAtIso ? `Saved: ${data.opensAt} → ${data.closesAt}` : "Not set — default three weeks (close = open + 21 days). Deploy is blocked until a window is saved."}</span>
        </div>
      </div>
      <div className="comp-row" style={{ gridTemplateColumns: "150px 1fr" }}><span className="dn">Reminders</span>
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center", fontSize: 12.5 }}>
          <label>Every <input type="number" min={1} max={14} value={every} disabled={!editable} style={{ ...inp, width: 64 }} onChange={(e) => setEvery(Math.max(1, Math.min(14, Number(e.target.value) || 1)))} /> days</label>
          {editable && every !== data.reminderEveryDays && <button className="btn ghost" style={{ padding: "6px 12px" }} disabled={busy !== null} onClick={() => save("every", { reminderEveryDays: every }, "Reminder cadence saved.")}>{busy === "every" ? "Saving…" : "Save cadence"}</button>}
          <span style={{ color: "var(--muted)" }}>to non-completers and their manager{data.lastReminderAt ? ` · last sent ${new Date(data.lastReminderAt).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}` : ""}</span>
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
  const [mode, setMode] = useState<"self" | "mgr">(data.selfEnabled ? "self" : "mgr");
  const [tr, setTr] = useState<{ byDept: { d: string; n: number; self: number; mgr: number }[]; totals: TrackTotals | null } | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const deployed = data.status === "live" || data.status === "closed";

  const load = () => fetch("/api/survey/tracking").then((r) => r.json()).then(setTr).catch(() => {});
  useEffect(() => { if (deployed) void load(); }, [deployed]);

  if (!deployed) {
    return <div className="card" style={{ textAlign: "center", padding: "48px 20px" }}><div className="serif" style={{ fontSize: 20, fontWeight: 600, marginBottom: 6 }}>Survey not deployed yet</div><p style={{ color: "var(--muted)", fontSize: 13 }}>Configure and deploy the survey to start tracking completion.</p></div>;
  }
  if (!tr || !tr.totals) return <div className="card">Loading completion…</div>;
  const t = tr.totals;

  async function remind() {
    setBusy(true); setMsg(null);
    try {
      const res = await fetch("/api/survey/remind", { method: "POST" });
      const d = await res.json().catch(() => ({} as { error?: string; employees?: number; managers?: number }));
      if (!res.ok) { setMsg({ ok: false, text: d.error || `Request failed (HTTP ${res.status}).` }); return; }
      setMsg({ ok: true, text: `Reminder sent to ${d.employees ?? 0} non-completer${d.employees === 1 ? "" : "s"} and ${d.managers ?? 0} manager${d.managers === 1 ? "" : "s"}.` });
      void load();
    } catch { setMsg({ ok: false, text: "Network error — please try again." }); }
    finally { setBusy(false); }
  }

  // Lowest first for the SELECTED source, so the Programme Admin can chase departments that are behind.
  const rows = [...tr.byDept].sort((a, b) => a[mode] - b[mode] || a.d.localeCompare(b.d));
  return (
    <>
      <div className="grid" data-cols style={{ gridTemplateColumns: "repeat(4,1fr)", marginBottom: 18 }}>
        <div className="kpi"><div className="lab">Self completion</div><div className="val">{t.selfEnabled ? t.selfPct : "—"}<small>{t.selfEnabled ? " %" : " off"}</small></div></div>
        <div className="kpi"><div className="lab">Manager completion</div><div className="val">{t.managerEnabled ? t.mgrPct : "—"}<small>{t.managerEnabled ? " %" : " off"}</small></div></div>
        <div className="kpi"><div className="lab">Invites sent</div><div className="val">{t.invitesSent}<small> · {t.invited} employees + {t.managers} managers</small></div></div>
        <div className="kpi"><div className="lab">Days to close</div><div className="val" style={t.status === "closed" ? { fontSize: 22 } : undefined}>{t.status === "closed" ? "Closed" : t.daysToClose ?? "—"}{t.status !== "closed" && <small> days</small>}</div></div>
      </div>
      <div className="card" style={{ marginBottom: 16, display: "flex", alignItems: "center", gap: 14, flexWrap: "wrap" }}>
        <div style={{ flex: 1, minWidth: 240, fontSize: 12.5, color: "#33403a" }}>
          <b>Reminders</b> go every {t.reminderEveryDays} day{t.reminderEveryDays === 1 ? "" : "s"} to non-completers and their manager{t.lastReminderAt ? ` — last sent ${new Date(t.lastReminderAt).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}` : " — none sent yet"}.
        </div>
        {data.canConfigure && t.status === "live" && <button className="btn ghost" disabled={busy} onClick={remind}>{busy ? "Sending…" : "Send reminder"}</button>}
        {msg && <div className={msg.ok ? "anchornote" : "login-error"} style={{ width: "100%", margin: 0 }}>{msg.ok ? <div>{msg.text}</div> : msg.text}</div>}
      </div>
      <div className="card">
        <div className="cardhead"><h3>Completion by department</h3>
          <div className="toggle"><button className={mode === "self" ? "on" : ""} disabled={!t.selfEnabled} onClick={() => setMode("self")}>Self</button><button className={mode === "mgr" ? "on" : ""} disabled={!t.managerEnabled} onClick={() => setMode("mgr")}>Manager</button></div>
        </div>
        <p style={{ color: "var(--muted)", fontSize: 12.5, margin: "-6px 0 14px" }}>Sorted lowest first, so the Programme Admin can chase departments that are behind.</p>
        {rows.length === 0 ? <div style={{ color: "var(--muted)", fontSize: 13 }}>No in-scope employees.</div> :
          rows.map((r) => (
            <div className="comp-row" key={r.d}><span className="dn">{r.d}</span><div className={`prog ${mode === "mgr" ? "mgr" : ""}`}><i style={{ width: `${r[mode]}%` }} /></div><span className="pct">{r[mode]}%<small> · {r.n}</small></span></div>
          ))}
      </div>
    </>
  );
}

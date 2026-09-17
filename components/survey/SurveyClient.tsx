"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import type { SurveyAnalysis } from "@/lib/analysis/survey-analysis";

function heatColor(gap: number): string {
  if (gap >= 2) return "var(--g-crit)";
  if (gap >= 1.3) return "var(--g-hi)";
  if (gap >= 0.7) return "var(--g-mod)";
  return "var(--g-ok)";
}

export interface SurveyData {
  analysis: SurveyAnalysis | null;
  frameworkVersion: string;
  status: "none" | "draft" | "live" | "closed";
  selfEnabled: boolean;
  managerEnabled: boolean;
  canConfigure: boolean;
  roleSummary: { title: string; type: string | null; skills: number; comps: number; skillQ: number; compQ: number; total: number }[];
  empCount: number;
  consented: number;
  scale: { level: number; name: string; descriptor: string }[];
  qPerComp: number;
  roleTitles: string[];
  preview: { role: string; total: number; skills: { name: string; requiredLevel: number }[]; competencies: { name: string; statements: string[] }[] } | null;
}

const AGREE = ["Rarely", "Sometimes", "Often", "Consistently"];

export function SurveyClient({ data }: { data: SurveyData }) {
  const [tab, setTab] = useState<"configure" | "track" | "analysis">(data.status === "live" || data.status === "closed" ? "track" : "configure");
  const live = data.status === "live";
  return (
    <>
      <div className="ph">
        <div><h1 className="serif">Survey</h1><p>Auto-built from the locked framework: each person is asked only about the skills mapped to their role, rated against the required level.</p></div>
        {live && <span className="livebadge"><span style={{ background: "var(--g-ok)", width: 7, height: 7, borderRadius: "50%" }} />Live</span>}
      </div>
      <div className="tabs">
        <button className={tab === "configure" ? "on" : ""} onClick={() => setTab("configure")}>Configure &amp; deploy</button>
        <button className={tab === "track" ? "on" : ""} onClick={() => setTab("track")}>Track completion</button>
        <button className={tab === "analysis" ? "on" : ""} onClick={() => setTab("analysis")}>Survey analysis</button>
      </div>
      {tab === "configure" ? <Configure data={data} /> : tab === "track" ? <Track data={data} /> : <Analysis data={data} />}
    </>
  );
}

function Analysis({ data }: { data: SurveyData }) {
  const a = data.analysis;
  if (!a || !a.hasData) {
    return <div className="card" style={{ textAlign: "center", padding: "44px 20px" }}><div className="serif" style={{ fontSize: 20, fontWeight: 600, marginBottom: 6 }}>No findings yet</div><p style={{ color: "var(--muted)", fontSize: 13 }}>Once the survey has submitted responses, the first-cut findings and the gaps-to-probe agenda appear here.</p></div>;
  }
  const sec = (n: string) => <div style={{ fontSize: 11, fontWeight: 700, color: "var(--muted)", textTransform: "uppercase", letterSpacing: ".05em", margin: "4px 0 8px" }}>{n}</div>;
  return (
    <>
      <div className="anchornote"><div><b>First-cut findings from the survey.</b> The headline picture and the shortlist of gaps to probe in focus groups — before the full modelling in Gap Analysis. Trust the coverage first, then the findings.</div></div>

      {sec("1 · Response & data quality")}
      <div className="grid" data-cols style={{ gridTemplateColumns: "repeat(4,1fr)", marginBottom: 8 }}>
        <div className="kpi"><div className="lab">Self-rating completion</div><div className="val">{a.quality.selfPct}<small>%</small></div></div>
        <div className="kpi"><div className="lab">Manager-rating completion</div><div className="val">{a.quality.mgrPct}<small>%</small></div></div>
        <div className="kpi"><div className="lab">Departments well-covered</div><div className="val">{a.quality.deptsWellCovered}<small> of {a.quality.deptsTotal}</small></div></div>
        <div className="kpi"><div className="lab">Rated above manager</div><div className="val">{a.quality.perceptionPct}<small>%</small></div></div>
      </div>
      <div className="card" style={{ marginBottom: 18 }}><div style={{ fontSize: 12.5, color: "#33403a" }}><b>Data-quality read:</b> {a.quality.perceptionPct}% of rated items were self-rated above the manager, so self-only findings are treated with care.{a.quality.lowCoverageDepts.length ? ` Coverage is thin in ${a.quality.lowCoverageDepts.slice(0, 3).join(", ")}.` : " Coverage is solid across departments."} <b>Findings below 60% coverage are flagged low-confidence and are not used to drive spend.</b></div></div>

      {sec("2 · The headline picture")}
      <div className="grid" data-cols style={{ gridTemplateColumns: "1.1fr 1fr", marginBottom: 18 }}>
        <div className="card"><div className="cardhead"><h3>What the survey found</h3></div>
          <div className="grid" style={{ gridTemplateColumns: "repeat(3,1fr)", gap: 10, marginBottom: 12 }}>
            <div className="kpi" style={{ padding: "11px 13px" }}><div className="lab">Avg gap</div><div className="val" style={{ fontSize: 20 }}>{a.headline.avgGap}</div></div>
            <div className="kpi" style={{ padding: "11px 13px" }}><div className="lab">Material gaps</div><div className="val" style={{ fontSize: 20 }}>{a.headline.materialGaps}</div></div>
            <div className="kpi" style={{ padding: "11px 13px" }}><div className="lab">Critical (C1)</div><div className="val" style={{ fontSize: 20 }}>{a.headline.c1Count}</div></div>
          </div>
          <p style={{ fontSize: 12.5, color: "#33403a", margin: 0 }}>Gaps computed as required − current (manager-anchored). The domain breakdown shows where they concentrate.</p>
        </div>
        <div className="card"><div className="cardhead"><h3>Gap by domain</h3><span className="chip">required − current</span></div>
          <div className="hbars">{a.headline.domainGap.length === 0 ? <div style={{ color: "var(--muted)", fontSize: 12.5 }}>No domain gaps yet.</div> : a.headline.domainGap.map((d) => (
            <div className="hbar-row" key={d.domain}><span className="hbar-lab">{d.domain}</span><div className="hbar-track"><i style={{ width: `${(d.gap / 3) * 100}%`, background: heatColor(d.gap) }} /></div><span className="hbar-val">{d.gap.toFixed(1)}</span></div>
          ))}</div>
        </div>
      </div>

      {sec("3 · Top flagged gaps")}
      <div className="card pad0" style={{ marginBottom: 18 }}>
        <table><thead><tr><th>Skill / competency</th><th>Domain</th><th>Gap</th><th>Criticality</th><th>Affected</th></tr></thead>
          <tbody>{a.topGaps.map((r) => (
            <tr key={r.itemKey}><td style={{ fontWeight: 600 }}>{r.name}</td><td>{r.domain ? <span className="pill">{r.domain}</span> : <span style={{ color: "var(--muted-2)" }}>competency</span>}</td><td className="gapnum" style={{ color: heatColor(r.gap) }}>{r.gap}</td><td><span className="crit" style={r.criticality !== "C1" ? { background: "#eef1ee", borderColor: "#dde3de", color: "#5c6b64" } : {}}>{r.criticality}</span></td><td>{r.headcount}</td></tr>
          ))}</tbody></table>
        <div style={{ padding: "12px 20px", fontSize: 11.5, color: "var(--muted-2)", borderTop: "1px solid var(--line)" }}>Ranked by gap × criticality × headcount. The full filterable model is in Gap Analysis.</div>
      </div>

      {sec("4 · Gaps to probe in focus groups — the FGD agenda")}
      <div className="card">
        <p style={{ fontSize: 12.5, color: "var(--muted)", margin: "-4px 0 14px" }}>These are the gaps the focus groups will test. Ratings can&apos;t say <i>why</i> a gap exists; the group can. Each becomes a question — the answer determines whether the survey reading is <b>corroborated</b>, <b>contradicted</b>, or <b>extended</b>.</p>
        <div style={{ display: "grid", gap: 10 }}>{a.probe.map((x, i) => (
          <div key={i} style={{ display: "flex", gap: 12, alignItems: "flex-start", padding: "11px 13px", border: "1px solid var(--line)", borderRadius: 9, background: "var(--paper)" }}>
            <span style={{ width: 22, height: 22, borderRadius: "50%", background: "var(--pine-050)", color: "var(--pine)", display: "grid", placeItems: "center", fontWeight: 700, fontSize: 11, flex: "0 0 22px", marginTop: 1 }}>{i + 1}</span>
            <div style={{ flex: 1 }}><div style={{ fontSize: 13, fontWeight: 600, color: "#33403a" }}>{x.question}</div><div style={{ fontSize: 11.5, color: "var(--muted)", marginTop: 3 }}>Survey finding: <b style={{ color: "#33403a" }}>{x.name}</b> · gap {x.gap} · {x.criticality} · {x.headcount} people · <span style={{ color: "var(--brass)" }}>{x.why}</span></div></div>
          </div>
        ))}</div>
      </div>
    </>
  );
}

function Configure({ data }: { data: SurveyData }) {
  const router = useRouter();
  const totals = data.roleSummary.map((r) => r.total).filter((t) => t > 0);
  const avg = totals.length ? Math.round(totals.reduce((a, b) => a + b, 0) / totals.length) : 0;
  const lo = totals.length ? Math.min(...totals) : 0;
  const hi = totals.length ? Math.max(...totals) : 0;
  const [previewRole, setPreviewRole] = useState(data.preview?.role ?? data.roleTitles[0] ?? "");
  const [previewMode, setPreviewMode] = useState<"respondent" | "admin">("respondent");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const live = data.status === "live";

  const reqBySkill = new Map((data.preview?.skills || []).map((s) => [s.name, s.requiredLevel]));

  async function deploy() {
    if (!data.canConfigure) { setErr("Only the Programme Admin can deploy the survey."); return; }
    setBusy(true); setErr(null);
    // ensure a survey exists, then deploy
    let res = await fetch("/api/survey", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({}) });
    let d = await res.json();
    if (!res.ok) { setErr(d.error || "Failed"); setBusy(false); return; }
    res = await fetch("/api/survey/deploy", { method: "POST" });
    d = await res.json();
    if (!res.ok) { setErr(d.error || "Deploy failed"); setBusy(false); return; }
    router.refresh();
    setBusy(false);
  }

  return (
    <>
      <div className="card" style={{ marginBottom: 16 }}>
        <div className="cardhead"><h3>Instrument &amp; question count</h3><span className="chip">auto-generated from Framework {data.frameworkVersion}</span></div>
        <p style={{ color: "var(--muted)", fontSize: 12.5, margin: "-6px 0 14px" }}>You do not write questions. Each mapped skill asks <b>1 proficiency rating</b>; each competency asks <b>{data.qPerComp} behavioural statements</b>. Question count varies by role.</p>
        <div className="card pad0" style={{ border: "1px solid var(--line)" }}>
          <table>
            <thead><tr><th>Role</th><th>Type</th><th>Skills</th><th>Skill Qs</th><th>Competencies</th><th>Comp Qs</th><th>Total questions</th></tr></thead>
            <tbody>
              {data.roleSummary.map((r) => {
                const on = r.title === previewRole;
                return (
                  <tr key={r.title} style={on ? { background: "var(--pine-050)" } : undefined}>
                    <td style={{ fontWeight: 600 }}>{r.title}</td><td style={{ color: "var(--muted)", fontSize: 12.5 }}>{r.type || "—"}</td>
                    <td>{r.skills}</td><td>{r.skills} × 1 = {r.skillQ}</td><td>{r.comps}</td><td>{r.comps} × {data.qPerComp} = {r.compQ}</td>
                    <td style={{ fontWeight: 700, color: on ? "var(--pine)" : "var(--ink)" }}>{r.total}</td>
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
      </div>

      <div className="grid" data-cols style={{ gridTemplateColumns: "1fr 1fr", alignItems: "start" }}>
        <div>
          <div className="card" style={{ marginBottom: 16 }}>
            <h3 style={{ marginBottom: 12 }}>Rating sources</h3>
            <div className="srcrow"><div className="sw on" /><div><div className="nm">Self-assessment</div><div className="ds">Each employee rates their own proficiency</div></div></div>
            <div className="srcrow"><div className="sw on" /><div><div className="nm">Manager rating</div><div className="ds">Line manager rates each direct report (Team Assessments)</div></div></div>
            <div className="srcrow off"><div className="sw lock" /><div><div className="nm">360-degree</div><div className="ds">Out of scope for this cycle</div></div></div>
          </div>
          <div className="card" style={{ marginBottom: 16 }}>
            <div className="cardhead"><h3>Proficiency scale</h3><span className="chip">from framework</span></div>
            {data.scale.map((s) => (
              <div className="scalerow" key={s.level}><span className="lv">{s.level}</span><span style={{ fontWeight: 600 }}>{s.name}</span><span style={{ color: "var(--muted)" }}>{s.descriptor}</span></div>
            ))}
          </div>
          <div className="deploybar">
            <div><div className="t">{live ? "Survey is live" : "Ready to deploy"}</div><div className="s">{live ? `Invites sent to ${data.consented} employees and their managers` : `Sends invites to ${data.consented} consented employees and their managers`}</div></div>
            <button className="btn white" disabled={busy || !data.canConfigure} onClick={live ? () => location.reload() : deploy}>{live ? "View tracking" : busy ? "Deploying…" : "Deploy survey"}</button>
          </div>
          {err && <div className="login-error" style={{ marginTop: 12 }}>{err}</div>}
        </div>

        <div className="card">
          <div className="cardhead"><h3>Actual survey preview</h3>
            <select value={previewRole} onChange={(e) => setPreviewRole(e.target.value)} style={{ fontFamily: "inherit", fontSize: 12.5, padding: "6px 10px", border: "1px solid var(--line)", borderRadius: 8, background: "#fff", cursor: "pointer" }}>
              {data.roleTitles.map((r) => <option key={r}>{r}</option>)}
            </select>
          </div>
          <div className="toggle" style={{ marginBottom: 12 }}>
            <button className={previewMode === "respondent" ? "on" : ""} onClick={() => setPreviewMode("respondent")}>Respondent view</button>
            <button className={previewMode === "admin" ? "on" : ""} onClick={() => setPreviewMode("admin")}>Admin view</button>
          </div>
          <p style={{ color: "var(--muted)", fontSize: 12.5, margin: "0 0 12px" }}>
            {previewMode === "admin"
              ? <><b>Admin view.</b> Shows the required level for each item so you can sanity-check the mapping. The respondent never sees this.</>
              : <><b>Respondent view.</b> Exactly what the employee sees: neutral options, nothing pre-selected, required level hidden.</>}
          </p>
          {data.preview && previewRole === data.preview.role ? (
            <div className="pv">
              <div className="pv-head"><div className="who">{data.preview.role} · self-assessment · {data.preview.total} questions</div><div className="q">Rate yourself honestly against each item</div></div>
              <div className="pv-sec"><span className="lab">Skills</span><span className="ct">{data.preview.skills.length} skills</span></div>
              {data.preview.skills.map((s) => (
                <div className="pv-item" key={s.name}>
                  <div className="sk">{s.name}</div>
                  {previewMode === "admin" && <div className="rq adminline">Required for this role: L{s.requiredLevel} · admin only, hidden from respondent</div>}
                  <div className="pv-rate"><div className="rl">Current proficiency</div>
                    <div className="pv-scale">{data.scale.map((x) => <div key={x.level} className={`pv-opt ${previewMode === "admin" && x.level === reqBySkill.get(s.name) ? "req" : ""}`}>{x.name}</div>)}</div>
                  </div>
                </div>
              ))}
              <div className="pv-sec"><span className="lab">Competencies</span><span className="ct">{data.preview.competencies.length} competencies</span></div>
              {data.preview.competencies.map((c) => (
                <div className="pv-item" key={c.name}>
                  <div className="sk">{c.name}</div>
                  <div className="rq">Rated through {c.statements.length} behavioural statements, averaged into a level</div>
                  {c.statements.map((st, i) => <div key={i}><div className="pv-stmt">{i + 1}. {st}</div><div className="pv-scale">{AGREE.map((o) => <div key={o} className="pv-opt">{o}</div>)}</div></div>)}
                </div>
              ))}
            </div>
          ) : (
            <div style={{ fontSize: 12.5, color: "var(--muted)", padding: 16 }}>No framework role matches “{previewRole}”. Roles come from the parsed JDs; this role has no mapped items.</div>
          )}
        </div>
      </div>
    </>
  );
}

function Track({ data }: { data: SurveyData }) {
  const [mode, setMode] = useState<"self" | "mgr">("self");
  const [tr, setTr] = useState<{ byDept: { d: string; n: number; self: number; mgr: number }[]; totals: { selfPct: number; mgrPct: number; invited: number; status: string } | null } | null>(null);

  useEffect(() => { fetch("/api/survey/tracking").then((r) => r.json()).then(setTr).catch(() => {}); }, []);

  if (data.status === "none" || data.status === "draft") {
    return <div className="card" style={{ textAlign: "center", padding: "48px 20px" }}><div className="serif" style={{ fontSize: 20, fontWeight: 600, marginBottom: 6 }}>Survey not deployed yet</div><p style={{ color: "var(--muted)", fontSize: 13 }}>Configure and deploy the survey to start tracking completion.</p></div>;
  }
  if (!tr || !tr.totals) return <div className="card">Loading completion…</div>;

  return (
    <>
      <div className="grid" data-cols style={{ gridTemplateColumns: "repeat(4,1fr)", marginBottom: 18 }}>
        <div className="kpi"><div className="lab">Self completion</div><div className="val">{tr.totals.selfPct}<small> %</small></div></div>
        <div className="kpi"><div className="lab">Manager completion</div><div className="val">{tr.totals.mgrPct}<small> %</small></div></div>
        <div className="kpi"><div className="lab">Invited</div><div className="val">{tr.totals.invited}<small> employees</small></div></div>
        <div className="kpi"><div className="lab">Status</div><div className="val" style={{ fontSize: 22 }}>{tr.totals.status}</div></div>
      </div>
      <div className="card">
        <div className="cardhead"><h3>Completion by department</h3>
          <div className="toggle"><button className={mode === "self" ? "on" : ""} onClick={() => setMode("self")}>Self</button><button className={mode === "mgr" ? "on" : ""} onClick={() => setMode("mgr")}>Manager</button></div>
        </div>
        <p style={{ color: "var(--muted)", fontSize: 12.5, margin: "-6px 0 14px" }}>Sorted lowest first, so the Programme Admin can chase departments that are behind.</p>
        {tr.byDept.length === 0 ? <div style={{ color: "var(--muted)", fontSize: 13 }}>No responses yet.</div> :
          tr.byDept.map((r) => (
            <div className="comp-row" key={r.d}><span className="dn">{r.d}</span><div className={`prog ${mode === "mgr" ? "mgr" : ""}`}><i style={{ width: `${r[mode]}%` }} /></div><span className="pct">{r[mode]}%<small> · {r.n}</small></span></div>
          ))}
      </div>
    </>
  );
}

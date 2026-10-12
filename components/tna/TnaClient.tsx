"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Icon } from "@/components/Icon";
import type { TnaReportData } from "@/lib/analysis/tna";
import type { TnaNarrative } from "@/lib/ai/tna-narrative";

export interface TnaClientData {
  orgName: string; cycle: string; frameworkVersion: string;
  report: TnaReportData;
  narrative: TnaNarrative | null;
  status: "draft" | "locked";
  approvedByName: string | null; approvedAt: string | null;
  aiConfigured: boolean; aiManual: boolean; canGenerate: boolean; canLock: boolean;
}

function heatColor(gap: number): string {
  if (gap >= 2) return "var(--g-crit)";
  if (gap >= 1.3) return "var(--g-hi)";
  if (gap >= 0.7) return "var(--g-mod)";
  return "var(--g-ok)";
}
const DIRCLS: Record<string, string> = { Corroborates: "corrob", Contradicts: "contra", Extends: "extend" };

function GapBar({ v, max }: { v: number; max: number }) {
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 7, minWidth: 118 }}>
      <span style={{ flex: 1, height: 7, borderRadius: 4, background: "#eef1ee", overflow: "hidden", display: "inline-block" }}><span style={{ display: "block", height: "100%", width: `${Math.min(100, (v / max) * 100)}%`, background: heatColor(v) }} /></span>
      <b style={{ fontSize: 11, color: heatColor(v) }}>{v.toFixed(1)}</b>
    </span>
  );
}

export function TnaClient({ data }: { data: TnaClientData }) {
  const router = useRouter();
  const [narrative, setNarrative] = useState<TnaNarrative | null>(data.narrative);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const locked = data.status === "locked";
  const r = data.report;

  async function generate() {
    setBusy(true); setErr(null);
    const res = await fetch("/api/tna", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "generate" }) });
    const d = await res.json();
    setBusy(false);
    if (!res.ok) { setErr(d.error || "Failed"); return; }
    setNarrative(d.narrative);
  }
  async function lock() {
    setBusy(true); setErr(null);
    const res = await fetch("/api/tna", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "lock" }) });
    const d = await res.json();
    setBusy(false);
    if (!res.ok) { setErr(d.error || "Failed"); return; }
    router.refresh();
  }

  return (
    <>
      <div className="ph">
        <div><h1 className="serif">TNA Report</h1><p>Needs ranked purely by the importance of the skills gap — with the perception-gap and triangulation findings. {locked ? "" : "AI narrative is editable in Draft."}</p></div>
        <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
          <span className={`chip ${locked ? "" : "brass"}`}>{locked ? `Locked · ${data.approvedByName}` : "Draft"}</span>
          {!locked && data.canGenerate && data.aiManual && <span className="chip">AI disabled (Manual)</span>}
          {!locked && data.canGenerate && !data.aiManual && <button className="btn ghost" disabled={busy || !data.aiConfigured} onClick={generate}><Icon name="cpu" size={14} style={{ verticalAlign: -2, marginRight: 5 }} />{busy ? "Working…" : narrative ? "Regenerate narrative" : "Generate AI narrative"}</button>}
          {!locked && <button className="btn" disabled={busy || !data.canLock || !narrative} onClick={lock}>Approve &amp; lock</button>}
        </div>
      </div>
      {err && <div className="login-error" style={{ marginBottom: 12 }}>{err}</div>}
      {!data.canLock && !locked && <p style={{ fontSize: 12, color: "var(--muted-2)", marginTop: -8, marginBottom: 12 }}>Only the HR Head can approve &amp; lock the report.</p>}

      <div className="report">
        <div className="rhead">
          <div className="k">TRAINING NEEDS ANALYSIS</div>
          <h2 className="serif">{data.orgName}</h2>
          <div style={{ fontSize: 12.5, color: "var(--muted)" }}>{[data.cycle, `Framework ${data.frameworkVersion}`, `Data cut-off ${new Date().toISOString().slice(0, 10)}`].filter(Boolean).join(" · ")}</div>
          {locked && <div style={{ fontSize: 12, color: "var(--g-ok)", fontWeight: 600, marginTop: 6 }}>✓ Approved &amp; locked by {data.approvedByName} · {data.approvedAt}</div>}
        </div>
        <div className="rbody">
          {/* Executive summary */}
          <h4>Executive summary</h4>
          <div className="rcallout" style={{ marginTop: 0 }}>
            <div className="cv">{r.ranked.length}</div>
            <div className="ct"><b>priority needs close the measured gaps</b>{r.headline.c1Count > 0 && <>, including <b>{r.headline.c1Count} C1-critical</b></>}.{(r.headline.heldCount + r.headline.netNewCount) > 0 && <> {r.headline.heldCount + r.headline.netNewCount} need{r.headline.heldCount + r.headline.netNewCount === 1 ? " is" : "s are"} <b>held for review</b> ({r.headline.heldCount} contradicted by focus groups, {r.headline.netNewCount} net-new).</>} {r.perceptionDist.over > 0 && <>A <b>{r.perceptionDist.over}% perception gap</b> (self above manager) is a data-quality signal, not a need — plan against manager-anchored ratings.</>}</div>
          </div>
          <div className="rkpi">
            <div className="b"><div className="l">Employees assessed</div><div className="v">{r.headline.assessed.toLocaleString()}</div></div>
            <div className="b"><div className="l">Critical (C1) gaps</div><div className="v">{r.headline.c1Count}</div></div>
            <div className="b"><div className="l">Ranked needs</div><div className="v">{r.headline.totalNeeds}</div></div>
            <div className="b"><div className="l">Avg proficiency gap</div><div className="v">{r.headline.avgGap}</div></div>
          </div>
          {narrative ? (
            <>
              {narrative.executiveOverview.split(/\n\n+/).map((p, i) => <p key={i}>{p}</p>)}
              {narrative.topFindings.length > 0 && <>
                <h4 style={{ fontSize: 15, margin: "16px 0 8px" }}>Top findings</h4>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>{narrative.topFindings.map((f, i) => (
                  <div key={i} style={{ position: "relative", border: "1px solid var(--line)", borderRadius: 10, padding: "12px 14px 13px 46px", background: "#fff" }}>
                    <div style={{ position: "absolute", left: 12, top: 12, width: 26, height: 26, borderRadius: 7, background: "var(--pine-050)", color: "var(--pine)", display: "grid", placeItems: "center", fontFamily: "'Fraunces',serif", fontWeight: 600, fontSize: 13 }}>{i + 1}</div>
                    <div style={{ fontSize: 12, color: "#33403a", lineHeight: 1.5 }}>{f}</div>
                  </div>
                ))}</div>
              </>}
              {narrative.topRecommendations.length > 0 && <>
                <h4 style={{ fontSize: 15, margin: "18px 0 8px" }}>Top recommendations</h4>
                <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>{narrative.topRecommendations.map((f, i) => (
                  <div key={i} style={{ display: "flex", gap: 12, alignItems: "flex-start", borderLeft: "3px solid var(--brass)", background: "var(--brass-050)", borderRadius: "0 10px 10px 0", padding: "12px 14px" }}>
                    <span style={{ color: "var(--brass)", fontWeight: 800, fontSize: 15, lineHeight: 1.3, flex: "0 0 auto" }}>→</span>
                    <div style={{ fontSize: 12, color: "#33403a", lineHeight: 1.5 }}>{f}</div>
                  </div>
                ))}</div>
              </>}
            </>
          ) : <p style={{ color: "var(--muted)" }}>No AI narrative yet. {data.aiManual ? "The report narrative step is set to Manual on the AI & Deployment page — the AI is not called." : data.canGenerate ? "Click “Generate AI narrative”." : ""}</p>}

          {/* Workforce snapshot */}
          <h4>Workforce snapshot</h4>
          <p style={{ margin: "0 0 8px" }}>{r.workforce.total} employees in scope · {r.workforce.byDept.length} departments.</p>
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>{r.workforce.byDept.map((d) => <span key={d.k} className="pill">{d.k}: {d.n}</span>)}</div>

          {/* Capability landscape */}
          {r.domainGap.length > 0 && <>
            <h4>Average gap by domain</h4>
            {(() => { const max = Math.max(0.1, ...r.domainGap.map((d) => d.gap)); return r.domainGap.map((d) => (
              <div className="rbar" key={d.domain}><span className="rl">{d.domain}</span><span className="rt"><i style={{ width: `${Math.min(100, (d.gap / max) * 100)}%`, background: heatColor(d.gap) }} /></span><span className="rv">{d.gap.toFixed(1)}</span></div>
            )); })()}
          </>}

          {/* Prioritised needs */}
          <h4>Priority training needs — the ranked training matrix</h4>
          <p style={{ margin: "0 0 8px" }}>Ranked by gap × criticality × headcount (BRD §2.4) — gap importance only. Contradicted (process/tooling) gaps are held out and appear under non-training; the perception gap never enters the ranking.</p>
          {(() => { const maxSev = Math.max(0.1, ...r.ranked.map((n) => n.gap)); return (
          <table className="rtable">
            <thead><tr><th>#</th><th>Need</th><th>Audience</th><th>People</th><th>Gap severity</th><th>Crit.</th><th>Priority</th></tr></thead>
            <tbody>
              {r.ranked.slice(0, 20).map((n, i) => (
                <tr key={n.itemKey}>
                  <td style={{ fontWeight: 700, color: "var(--muted)" }}>{i + 1}</td>
                  <td><b>{n.name}</b>{n.triangulation && <> <span className={`tag ${DIRCLS[n.triangulation]}`}>{n.triangulation}</span></>}<div style={{ fontSize: 10.5, color: "var(--muted-2)" }}>{n.interventionType}{n.domain ? ` · ${n.domain}` : ""}</div></td>
                  <td style={{ fontSize: 11.5, color: "var(--muted)" }}>{n.departments.slice(0, 3).join(", ")}{n.departments.length > 3 ? ` +${n.departments.length - 3}` : ""}</td>
                  <td>{n.headcount}</td>
                  <td><GapBar v={n.gap} max={maxSev} /></td>
                  <td><span className="crit" style={n.criticality !== "C1" ? { background: "#eef1ee", borderColor: "#dde3de", color: "#5c6b64" } : {}}>{n.criticality}</span></td>
                  <td><span className={`ptag ${n.bandCls === "ok" ? "lo" : n.bandCls}`}>{n.band}</span></td>
                </tr>
              ))}
            </tbody>
          </table>); })()}

          {/* Perception gap */}
          {r.perception.length > 0 && <>
            <h4>Perception gap (self vs manager)</h4>
            <div className="rcallout"><div className="cv">{r.perceptionDist.over}%</div><div className="ct"><b>rate themselves above their manager</b> — {r.perceptionDist.aligned}% aligned · {r.perceptionDist.under}% under-confident. A data-quality and self-awareness signal, not a training need; it does not enter the gap-importance ranking.</div></div>
            <table><thead><tr><th>Item</th><th>Avg self</th><th>Avg manager</th><th>Delta</th></tr></thead>
              <tbody>{r.perception.map((p) => <tr key={p.itemKey}><td style={{ fontWeight: 600 }}>{p.name}</td><td>{p.avgSelf.toFixed(1)}</td><td>{p.avgManager.toFixed(1)}</td><td style={{ fontWeight: 700, color: p.delta > 0 ? "var(--g-hi)" : "var(--pine)" }}>{p.delta > 0 ? "+" : ""}{p.delta.toFixed(1)}</td></tr>)}</tbody></table>
          </>}

          {/* Triangulation findings */}
          {r.triangulation.length > 0 && <>
            <h4>Triangulation findings</h4>
            <div style={{ display: "grid", gap: 8 }}>{r.triangulation.map((t, i) => (
              <div key={i} className="finding"><span className={`tag ${DIRCLS[t.direction]}`} style={{ flex: "0 0 auto" }}>{t.direction}</span><div><b>{t.name}</b> — {t.item} · root cause {t.rootCause}</div></div>
            ))}</div>
          </>}

          {/* Non-training */}
          {r.nonTraining.length > 0 && <>
            <h4>Non-training interventions</h4>
            <p style={{ margin: "0 0 8px" }}>Gaps the focus groups contradicted — the cause is process or tooling, not skill. Held out of the training roadmap and routed to the right owner.</p>
            <div style={{ display: "grid", gap: 8 }}>{r.nonTraining.map((n) => (
              <div key={n.themeId} className="card" style={{ marginBottom: 0, borderLeft: `3px solid ${n.rootCause === "Tooling" ? "var(--pine)" : "#795618"}` }}>
                <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 4 }}><span className="tag contra">Contradicts</span><b>{n.name}</b><span className="crit" style={{ marginLeft: "auto", background: "var(--brass-050)", color: "#795618", borderColor: "#e8d6ad" }}>{n.rootCause}</span></div>
                <div style={{ fontSize: 12.5, color: "#33403a" }}>{n.recommendedAction} <b style={{ color: "var(--pine)" }}>→ {n.route}</b></div>
                {n.evidence && <div style={{ fontSize: 11.5, color: "var(--muted)", marginTop: 4 }}>Evidence: &ldquo;{n.evidence}&rdquo;</div>}
              </div>
            ))}</div>
          </>}

          <h4>Next steps</h4>
          <p style={{ margin: 0 }}>These ranked needs feed TNI (programme demand items), the 12-month roadmap and the training calendar. Non-training items are routed separately and excluded from the training plan.</p>
        </div>
      </div>
    </>
  );
}

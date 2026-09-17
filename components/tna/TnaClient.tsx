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
  aiConfigured: boolean; canGenerate: boolean; canLock: boolean;
}

function heatColor(gap: number): string {
  if (gap >= 2) return "var(--g-crit)";
  if (gap >= 1.3) return "var(--g-hi)";
  if (gap >= 0.7) return "var(--g-mod)";
  return "var(--g-ok)";
}
const DIRCLS: Record<string, string> = { Corroborates: "corrob", Contradicts: "contra", Extends: "extend" };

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
          {!locked && data.canGenerate && <button className="btn ghost" disabled={busy || !data.aiConfigured} onClick={generate}><Icon name="cpu" size={14} style={{ verticalAlign: -2, marginRight: 5 }} />{busy ? "Working…" : narrative ? "Regenerate narrative" : "Generate AI narrative"}</button>}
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
          {/* Executive overview */}
          <h4>Executive overview</h4>
          {narrative ? (
            <>
              {narrative.executiveOverview.split(/\n\n+/).map((p, i) => <p key={i}>{p}</p>)}
              {narrative.topFindings.length > 0 && <>
                <div style={{ fontSize: 12, fontWeight: 700, color: "var(--muted)", margin: "10px 0 6px" }}>TOP FINDINGS</div>
                <div className="findings">{narrative.topFindings.map((f, i) => <div className="finding" key={i}><span className="n">{i + 1}</span>{f}</div>)}</div>
              </>}
              {narrative.topRecommendations.length > 0 && <>
                <div style={{ fontSize: 12, fontWeight: 700, color: "var(--muted)", margin: "14px 0 6px" }}>TOP RECOMMENDATIONS</div>
                <div className="findings">{narrative.topRecommendations.map((f, i) => <div className="finding" key={i}><span className="n">→</span>{f}</div>)}</div>
              </>}
            </>
          ) : <p style={{ color: "var(--muted)" }}>No AI narrative yet. {data.canGenerate ? "Click “Generate AI narrative”." : ""}</p>}

          {/* Headline */}
          <h4>Headline</h4>
          <div className="grid" style={{ gridTemplateColumns: "repeat(4,1fr)", gap: 10 }}>
            <div className="kpi" style={{ padding: "11px 13px" }}><div className="lab">Avg gap</div><div className="val" style={{ fontSize: 20 }}>{r.headline.avgGap}</div></div>
            <div className="kpi" style={{ padding: "11px 13px" }}><div className="lab">Material gaps</div><div className="val" style={{ fontSize: 20 }}>{r.headline.materialGaps}</div></div>
            <div className="kpi" style={{ padding: "11px 13px" }}><div className="lab">Critical (C1)</div><div className="val" style={{ fontSize: 20 }}>{r.headline.c1Count}</div></div>
            <div className="kpi" style={{ padding: "11px 13px" }}><div className="lab">Ranked needs</div><div className="val" style={{ fontSize: 20 }}>{r.headline.totalNeeds}</div></div>
          </div>

          {/* Workforce snapshot */}
          <h4>Workforce snapshot</h4>
          <p style={{ margin: "0 0 8px" }}>{r.workforce.total} employees in scope · {r.workforce.byDept.length} departments.</p>
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>{r.workforce.byDept.map((d) => <span key={d.k} className="pill">{d.k}: {d.n}</span>)}</div>

          {/* Prioritised needs */}
          <h4>Prioritised needs — the ranked training matrix</h4>
          <p style={{ margin: "0 0 8px" }}>Ranked by gap × criticality × headcount (BRD §2.4). Contradicted (process/tooling) gaps are held out and appear under non-training.</p>
          <table>
            <thead><tr><th>#</th><th>Need</th><th>Domain</th><th>Gap</th><th>Crit</th><th>Headcount</th><th>Priority</th><th>Intervention</th></tr></thead>
            <tbody>
              {r.ranked.slice(0, 20).map((n, i) => (
                <tr key={n.itemKey}>
                  <td style={{ color: "var(--muted-2)" }}>{i + 1}</td>
                  <td style={{ fontWeight: 600 }}>{n.name}{n.triangulation && <> <span className={`tag ${DIRCLS[n.triangulation]}`}>{n.triangulation}</span></>}</td>
                  <td>{n.domain ? <span className="pill">{n.domain}</span> : "—"}</td>
                  <td className="gapnum" style={{ color: heatColor(n.gap) }}>{n.gap}</td>
                  <td><span className="crit" style={n.criticality !== "C1" ? { background: "#eef1ee", borderColor: "#dde3de", color: "#5c6b64" } : {}}>{n.criticality}</span></td>
                  <td>{n.headcount}</td>
                  <td><span className={`sev ${n.bandCls}`}>{n.band}</span></td>
                  <td style={{ fontSize: 12, color: "var(--muted)" }}>{n.interventionType}</td>
                </tr>
              ))}
            </tbody>
          </table>

          {/* Perception gap */}
          {r.perception.length > 0 && <>
            <h4>Perception gap (self vs manager)</h4>
            <p style={{ margin: "0 0 8px" }}>A finding, not a need — a large self-above-manager divergence flags calibration or visibility.</p>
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

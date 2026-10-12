"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Icon } from "@/components/Icon";
import type { ConsolidatedRequest } from "@/lib/analysis/tni";
import type { NonTrainingItem } from "@/lib/analysis/tna";

// Band relative to the cycle's top programme score (cut-points are configurable per engagement).
function priorityBand(score: number, maxScore: number): { t: "High" | "Medium" | "Low"; cls: string } {
  const m = Math.max(1, maxScore);
  if (score >= 0.5 * m) return { t: "High", cls: "hi" };
  if (score >= 0.2 * m) return { t: "Medium", cls: "mod" };
  return { t: "Low", cls: "ok" };
}

export interface TniData {
  programmes: { id: string; name: string; domain: string | null; itemType: string; targetLevel: number; criticality: string; headcount: number; priority: number; interventionType: string | null; audience: string[]; gapSeverity: number }[];
  requests: ConsolidatedRequest[];
  nonTraining: NonTrainingItem[];
  reqThreshold: number;
  canGenerate: boolean;
}

export function TniClient({ data }: { data: TniData }) {
  const router = useRouter();
  const [tab, setTab] = useState<"programmes" | "requests" | "nontraining">("programmes");
  const [busy, setBusy] = useState(false);

  async function generate() {
    setBusy(true);
    await fetch("/api/tni", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "generate" }) });
    setBusy(false); router.refresh();
  }

  return (
    <>
      <div className="ph">
        <div><h1 className="serif">TNI &amp; Programmes</h1><p>Individual needs and employee requests, deduplicated into programme demand.</p></div>
        {data.canGenerate && <button className="btn" disabled={busy} onClick={generate}>{busy ? "Generating…" : data.programmes.length ? "Regenerate programmes" : "Generate programmes"}</button>}
      </div>
      <div className="tabs">
        <button className={tab === "programmes" ? "on" : ""} onClick={() => setTab("programmes")}>Programmes ({data.programmes.length})</button>
        <button className={tab === "requests" ? "on" : ""} onClick={() => setTab("requests")}>Employee requests ({data.requests.reduce((a, r) => a + r.count, 0)})</button>
        <button className={tab === "nontraining" ? "on" : ""} onClick={() => setTab("nontraining")}>Non-training ({data.nonTraining.length})</button>
      </div>
      {tab === "programmes" ? <Programmes data={data} /> : tab === "requests" ? <Requests data={data} /> : <NonTraining data={data} />}
    </>
  );
}

function Programmes({ data }: { data: TniData }) {
  if (data.programmes.length === 0) return <div className="emptybox">No programmes yet. Click &ldquo;Generate programmes&rdquo; to cluster the ranked needs into demand items.</div>;
  const maxPriority = Math.max(1, ...data.programmes.map((p) => p.priority));
  return (
    <>
      <div className="anchornote"><div><b>Programme demand items.</b> Deduplicated needs clustered by canonical item, target level and audience, each with a headcount and a gap-importance priority — ranked exactly as the TNA. Audience segmentation survives the merge.</div></div>
      {data.programmes.map((p) => {
        const band = priorityBand(p.priority, maxPriority);
        return (
          <div className="prog-card" key={p.id}>
            <div className="pc-top">
              <div style={{ flex: 1 }}><div className="pc-nm">{p.name}</div><div className="pc-meta">{[p.domain, `target L${p.targetLevel}`, p.interventionType].filter(Boolean).join(" · ")}</div></div>
              <span className={`sev ${band.cls}`}>{band.t}</span>
              <span className="crit" style={p.criticality !== "C1" ? { background: "#eef1ee", borderColor: "#dde3de", color: "#5c6b64" } : {}}>{p.criticality}</span>
              <span className="pill">{p.headcount} people</span>
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, marginTop: 11 }}>
              <div style={{ border: "1px solid var(--line)", borderRadius: 9, padding: "9px 12px", background: "#fbfcfb" }}>
                <div style={{ fontSize: 9.5, fontWeight: 700, color: "var(--brass)", letterSpacing: ".05em", textTransform: "uppercase", marginBottom: 6 }}>The need · indicator</div>
                <div style={{ display: "flex", flexWrap: "wrap", gap: "5px 14px", fontSize: 11.5, color: "#33403a" }}><span><b>{p.gapSeverity.toFixed(1)}</b> gap severity</span><span><b>{p.headcount}</b> people</span><span><b>{p.criticality}</b> critical</span><span>{band.t} priority</span></div>
              </div>
              <div style={{ border: "1px solid #cfe0d6", borderRadius: 9, padding: "9px 12px", background: "var(--pine-050)" }}>
                <div style={{ fontSize: 9.5, fontWeight: 700, color: "var(--pine)", letterSpacing: ".05em", textTransform: "uppercase", marginBottom: 6 }}>Proposed programme · solution</div>
                <div style={{ display: "flex", flexWrap: "wrap", gap: "5px 14px", fontSize: 11.5, color: "#33403a" }}><span><b>{p.interventionType ?? "formal training"}</b></span><span><b>{Math.max(1, p.audience.length)}</b> cohort{p.audience.length > 1 ? "s" : ""}</span><span>{p.audience.length ? p.audience.join(", ") : "All"}{p.targetLevel ? ` · to L${p.targetLevel}` : ""}</span></div>
              </div>
            </div>
            {p.audience.length > 0 && <div style={{ marginTop: 9 }}>{p.audience.map((a) => <span key={a} className="cohort">{a}</span>)}</div>}
          </div>
        );
      })}
    </>
  );
}

function Requests({ data }: { data: TniData }) {
  if (data.requests.length === 0) return <div className="emptybox">No employee development requests yet.</div>;
  const total = data.requests.reduce((a, r) => a + r.count, 0);
  const candidates = data.requests.filter((r) => r.candidate && r.match === "netnew").length;
  return (
    <>
      <div className="anchornote"><Icon name="users" size={16} /><div><b>Employees send their own requests; the engine deduplicates them.</b> Each is consolidated into one demand item with its count and departments. Requests are a demand signal, not a measured gap.</div></div>
      <div className="grid" data-cols style={{ gridTemplateColumns: "repeat(3,1fr)", marginBottom: 16 }}>
        <div className="kpi"><div className="lab">Individual requests</div><div className="val">{total}</div></div>
        <div className="kpi"><div className="lab">Consolidated</div><div className="val">{data.requests.length}<small> distinct</small></div></div>
        <div className="kpi"><div className="lab">Candidate programmes</div><div className="val">{candidates}<small> over {data.reqThreshold}</small></div></div>
      </div>
      {data.requests.map((r, i) => (
        <div className="reqcard" key={i}>
          <div className="rc-top">
            <span className="rc-n">{r.count}</span>
            <div style={{ flex: 1 }}><div className="rc-nm">{r.what}{r.candidate && <span className="candchip">candidate programme</span>}</div><div className="rc-sub">{r.count} employee{r.count !== 1 ? "s" : ""} across {r.departments.length} department{r.departments.length !== 1 ? "s" : ""}{r.reasons[0] ? ` · “${r.reasons[0]}”` : ""}</div></div>
            <span className={`matchtag ${r.match}`}>{r.match === "gap" ? `Matches: ${r.matchTo}` : r.match === "netnew" ? "Net-new" : "Individual / niche"}</span>
          </div>
        </div>
      ))}
    </>
  );
}

function NonTraining({ data }: { data: TniData }) {
  if (data.nonTraining.length === 0) return <div className="emptybox">No non-training interventions. These appear when a confirmed focus-group theme contradicts a survey gap (process/tooling cause).</div>;
  return (
    <>
      <div className="anchornote"><Icon name="sliders" size={16} /><div><b>Not every gap is a training need.</b> These surfaced as apparent skills gaps but focus groups <b style={{ color: "var(--g-hi)" }}>contradicted</b> that reading — the cause is process or tooling. Each is routed to the right non-training lever.</div></div>
      <div style={{ display: "grid", gap: 12 }}>
        {data.nonTraining.map((n) => (
          <div className="card" key={n.themeId} style={{ marginBottom: 0, borderLeft: `3px solid ${n.rootCause === "Tooling" ? "var(--pine)" : "#795618"}` }}>
            <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 8 }}><span className="tag contra">Contradicts</span><span style={{ fontWeight: 600, fontSize: 14 }}>{n.name}</span><span className="crit" style={{ marginLeft: "auto", background: "var(--brass-050)", color: "#795618", borderColor: "#e8d6ad" }}>{n.rootCause}</span></div>
            <div style={{ display: "grid", gridTemplateColumns: "1fr auto", gap: 12, alignItems: "center", padding: "11px 13px", background: n.rootCause === "Tooling" ? "var(--pine-050)" : "var(--brass-050)", border: "1px solid var(--line)", borderRadius: 9 }}>
              <div><div style={{ fontSize: 10.5, fontWeight: 700, color: n.rootCause === "Tooling" ? "var(--pine)" : "#795618", textTransform: "uppercase", letterSpacing: ".04em", marginBottom: 3 }}>Recommended non-training action</div><div style={{ fontSize: 12.5, color: "#33403a" }}>{n.recommendedAction}</div></div>
              <span style={{ fontSize: 12, fontWeight: 700, color: n.rootCause === "Tooling" ? "var(--pine)" : "#795618", whiteSpace: "nowrap" }}>→ {n.route}</span>
            </div>
            {n.evidence && <div style={{ marginTop: 9, fontSize: 11.5, color: "var(--muted)" }}><b style={{ color: "var(--pine)" }}>Evidence:</b> &ldquo;{n.evidence}&rdquo;</div>}
          </div>
        ))}
      </div>
      <p style={{ color: "var(--muted-2)", fontSize: 11, marginTop: 10 }}>Held out of the training roadmap by design. Direction and root cause are facilitator judgements, AI-assisted, not computed verdicts.</p>
    </>
  );
}

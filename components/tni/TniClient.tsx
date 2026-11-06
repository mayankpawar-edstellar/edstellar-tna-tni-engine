"use client";
import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Icon } from "@/components/Icon";
import { DefaultedBadge } from "@/components/tni/Defaulted";
import type { ConsolidatedRequest, TniProgrammeRow, NetNewNeed, tniSummary, requestSummary } from "@/lib/analysis/tni";
import type { NonTrainingItem, nonTrainingSummary } from "@/lib/analysis/tna";

// Band relative to the cycle's top programme score (cut-points are configurable per engagement).
function priorityBand(score: number, maxScore: number): { t: "High" | "Medium" | "Low"; cls: string } {
  const m = Math.max(1, maxScore);
  if (score >= 0.5 * m) return { t: "High", cls: "hi" };
  if (score >= 0.2 * m) return { t: "Medium", cls: "mod" };
  return { t: "Low", cls: "ok" };
}

export interface TniData {
  programmes: TniProgrammeRow[];
  requests: Omit<ConsolidatedRequest, "requesterIds">[];
  nonTraining: NonTrainingItem[];
  netNew: NetNewNeed[];
  summary: ReturnType<typeof tniSummary>;
  requestSummary: ReturnType<typeof requestSummary>;
  nonTrainingSummary: ReturnType<typeof nonTrainingSummary>;
  reqThreshold: number;
  canGenerate: boolean;
  canDecide: boolean;
  canSetThreshold: boolean;
  sentToRoadmapAt: string | null;
}

const CRIT_ORDER: Record<string, number> = { C1: 0, C2: 1, C3: 2, C4: 3 };
const greyCrit = { background: "#eef1ee", borderColor: "#dde3de", color: "#5c6b64" };

export function TniClient({ data }: { data: TniData }) {
  const router = useRouter();
  const [tab, setTab] = useState<"programmes" | "requests" | "nontraining">("programmes");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const sent = !!data.sentToRoadmapAt;

  async function post(body: Record<string, unknown>) {
    setBusy(true); setErr(null);
    const res = await fetch("/api/tni", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const d = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) { setErr(d.error || "Failed"); return false; }
    router.refresh();
    return true;
  }

  return (
    <>
      <div className="ph">
        <div><h1 className="serif">TNI &amp; Programmes</h1><p>Individual needs and employee requests, deduplicated into programme demand.</p></div>
        <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
          {data.canGenerate && <button className="btn ghost" disabled={busy} onClick={() => post({ action: "generate" })}>{busy ? "Working…" : data.programmes.length ? "Regenerate programmes" : "Generate programmes"}</button>}
          {data.canDecide && data.programmes.length > 0 && <a className="btn ghost" href="/api/tni/export"><Icon name="file" size={14} style={{ verticalAlign: -2, marginRight: 5 }} />Export TNI</a>}
          {sent ? (
            <>
              <span className="chip" title={`Sent ${new Date(data.sentToRoadmapAt!).toLocaleString()}`}>Sent to roadmap</span>
              <Link className="btn" href="/roadmap">Go to roadmap ›</Link>
            </>
          ) : data.canDecide && <button className="btn" disabled={busy || data.programmes.length === 0} onClick={() => post({ action: "sendToRoadmap" })}>Send to roadmap</button>}
        </div>
      </div>
      {err && <div className="login-error" style={{ marginBottom: 12 }}>{err}</div>}
      <div className="tabs">
        <button className={tab === "programmes" ? "on" : ""} onClick={() => setTab("programmes")}>Programmes ({data.programmes.length})</button>
        <button className={tab === "requests" ? "on" : ""} onClick={() => setTab("requests")}>Employee requests ({data.requests.length})</button>
        <button className={tab === "nontraining" ? "on" : ""} onClick={() => setTab("nontraining")}>Non-training interventions ({data.nonTraining.length})</button>
      </div>
      {tab === "programmes" ? <Programmes data={data} /> : tab === "requests" ? <Requests data={data} post={post} busy={busy} /> : <NonTraining data={data} />}
    </>
  );
}

function Programmes({ data }: { data: TniData }) {
  const [sort, setSort] = useState<"priority" | "headcount" | "criticality">("priority");
  const [open, setOpen] = useState<string | null>(null);
  const sorted = useMemo(() => {
    const ps = [...data.programmes];
    if (sort === "headcount") ps.sort((a, b) => b.headcount - a.headcount || b.priority - a.priority);
    else if (sort === "criticality") ps.sort((a, b) => (CRIT_ORDER[a.criticality] ?? 9) - (CRIT_ORDER[b.criticality] ?? 9) || b.priority - a.priority);
    else ps.sort((a, b) => b.priority - a.priority);
    return ps;
  }, [data.programmes, sort]);
  const s = data.summary;

  return (
    <>
      {data.programmes.length === 0 ? (
        <div className="emptybox">No programmes yet. Click &ldquo;Generate programmes&rdquo; to cluster the ranked needs into demand items.</div>
      ) : (
        <>
          <div className="grid" data-cols style={{ gridTemplateColumns: "repeat(4,1fr)", marginBottom: 10 }}>
            <div className="kpi"><div className="lab">Needs consolidated</div><div className="val">{s.consolidated}</div></div>
            <div className="kpi"><div className="lab">Duplicates merged</div><div className="val">{s.merged}</div></div>
            <div className="kpi"><div className="lab">Programmes formed</div><div className="val">{s.programmes}</div></div>
            <div className="kpi"><div className="lab">Net-new (provisional)</div><div className="val">{s.netNew}</div></div>
          </div>
          <p style={{ fontSize: 11.5, color: "var(--muted)", margin: "0 0 14px" }}>{s.consolidated} needs consolidated − {s.merged} duplicates merged = {s.deduplicated} deduplicated needs behind {s.programmes} programmes. Same-person self + manager signals are merged first, then many people with the same need are clustered.</p>
          <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 12 }}>
            <div className="anchornote" style={{ flex: 1, margin: 0 }}><div><b>Programme demand items.</b> Ranked exactly as the TNA: priority = severity × criticality weight × headcount. Audience cohorts survive the merge. Items below 60% response coverage are low confidence and excluded from spend.</div></div>
            <div className="sel" style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 12 }}><label style={{ color: "var(--muted)" }}>Sort</label>
              <select value={sort} onChange={(e) => setSort(e.target.value as typeof sort)} style={{ fontFamily: "inherit", fontSize: 12.5, padding: "6px 9px", border: "1px solid var(--line)", borderRadius: 7, background: "#fff" }}>
                <option value="priority">Priority</option><option value="headcount">Headcount</option><option value="criticality">Criticality</option>
              </select>
            </div>
          </div>
          {sorted.map((p) => <ProgrammeCard key={p.id} p={p} maxPriority={Math.max(1, ...data.programmes.map((x) => x.priority))} open={open === p.id} toggle={() => setOpen(open === p.id ? null : p.id)} />)}
        </>
      )}

      {data.netNew.length > 0 && (
        <div className="card pad0" style={{ marginTop: 18 }}>
          <div style={{ padding: "14px 20px", borderBottom: "1px solid var(--line)" }}>
            <h3 style={{ fontSize: 14 }}>Net-new needs <span style={{ fontWeight: 400, color: "var(--muted)", fontSize: 12 }}>— provisional · not ranked, not sent to the roadmap and not scheduled until the framework amendment is accepted</span></h3>
          </div>
          <table><thead><tr><th>Need</th><th>Domain</th><th>Facilitator severity</th><th>Approximate audience</th><th>Status</th></tr></thead>
            <tbody>{data.netNew.map((n) => (
              <tr key={n.themeId}><td style={{ fontWeight: 600 }}>{n.name} <span className="tag extend">Extends</span></td><td>{n.domain ?? "—"}</td><td>{n.severity}</td><td style={{ fontSize: 12.5, color: "var(--muted)" }}>{n.audience}</td><td><span className="chip">routed to framework</span></td></tr>
            ))}</tbody></table>
        </div>
      )}
    </>
  );
}

function ProgrammeCard({ p, maxPriority, open, toggle }: { p: TniProgrammeRow; maxPriority: number; open: boolean; toggle: () => void }) {
  const band = priorityBand(p.priority, maxPriority);
  const sc = p.sourceCounts;
  const srcColor: Record<string, string> = { Self: "var(--pine)", Manager: "var(--brass-700)", FGD: "var(--g-hi)" };
  return (
    <div className="prog-card">
      <div className="pc-top">
        <span style={{ fontFamily: "'Fraunces',serif", fontWeight: 600, fontSize: 18, color: "var(--muted-2)", minWidth: 30 }}>#{p.rank}</span>
        <div style={{ flex: 1 }}>
          <div className="pc-nm">{p.name} <span className={`kindtag ${p.itemType}`}>{p.itemType}</span>{p.lowConfidence && <span className="chip" style={{ marginLeft: 8, color: "var(--g-hi)", borderColor: "var(--g-hi)" }} title="Below 60% response coverage — low confidence; excluded from spend">low confidence · {p.coverage}%</span>}</div>
          <div className="pc-meta">{[p.domain, `target L${p.targetLevel}`, p.interventionType].filter(Boolean).join(" · ")}</div>
        </div>
        <span className={`sev ${band.cls}`}>{band.t}</span>
        <span className="crit" style={p.criticality !== "C1" ? greyCrit : {}}>{p.criticality}</span>{p.criticalityDefaulted && <DefaultedBadge what="criticality" />}
        <span className="pill">{p.headcount} people</span>
      </div>
      <div style={{ display: "flex", alignItems: "center", gap: 12, marginTop: 10 }}>
        <div style={{ flex: 1, height: 6, borderRadius: 4, background: "#eef1ee", overflow: "hidden" }} title="Relative priority (share of the top programme's score)"><i style={{ display: "block", height: "100%", width: `${Math.round((p.priority / maxPriority) * 100)}%`, background: band.cls === "hi" ? "var(--g-hi)" : band.cls === "mod" ? "var(--g-mod)" : "var(--g-ok)" }} /></div>
        <span style={{ fontSize: 12, color: "#33403a", whiteSpace: "nowrap", fontVariantNumeric: "tabular-nums" }} title="severity × criticality weight × headcount = score"><b>{p.calculation}</b></span>
      </div>
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 6, marginTop: 9 }}>
        {p.cohorts.map((c) => <span key={c.dept} className="cohort">{c.dept}{c.n ? ` · ${c.n}` : ""}</span>)}
        <button className="expandbtn" onClick={toggle}>{open ? "Hide deduplication detail" : "Deduplication detail ›"}</button>
      </div>
      {open && (
        <div style={{ marginTop: 12, borderTop: "1px solid var(--line-2)", paddingTop: 12, display: "grid", gridTemplateColumns: "minmax(0,1fr) minmax(0,1.4fr)", gap: 14 }}>
          <div>
            <div style={{ fontSize: 9.5, fontWeight: 700, color: "var(--brass)", letterSpacing: ".05em", textTransform: "uppercase", marginBottom: 6 }}>Source counts</div>
            <div style={{ fontSize: 12.5, color: "#33403a", display: "grid", gap: 3 }}>
              <span><b>{sc.self}</b> self ratings</span><span><b>{sc.manager}</b> manager ratings</span><span><b>{sc.fgd}</b> focus-group themes</span>
              <span style={{ marginTop: 4 }}><b>{sc.collapsed}</b> signals collapsed into one programme ({sc.people} people)</span>
            </div>
            <div style={{ fontSize: 9.5, fontWeight: 700, color: "var(--brass)", letterSpacing: ".05em", textTransform: "uppercase", margin: "12px 0 6px" }}>Audience cohorts</div>
            <table style={{ fontSize: 12 }}><tbody>{p.cohorts.map((c) => <tr key={c.dept}><td>{c.dept}</td><td style={{ textAlign: "right" }}>{c.n}</td></tr>)}</tbody></table>
          </div>
          <div>
            <div style={{ fontSize: 9.5, fontWeight: 700, color: "var(--brass)", letterSpacing: ".05em", textTransform: "uppercase", marginBottom: 6 }}>Trace to constituent needs</div>
            <div style={{ maxHeight: 220, overflowY: "auto", fontSize: 12 }}>
              {p.trace.length === 0 ? <div style={{ color: "var(--muted)" }}>No trace recorded — regenerate programmes.</div> : p.trace.map((t, i) => (
                <div key={i} style={{ display: "flex", gap: 8, alignItems: "center", padding: "3px 0", borderBottom: "1px solid var(--line-2)" }}>
                  <span style={{ fontSize: 10, fontWeight: 700, color: srcColor[t.source], minWidth: 54 }}>{t.source}</span>
                  <span style={{ flex: 1 }}>{t.employee}{t.department ? <span style={{ color: "var(--muted-2)" }}> · {t.department}</span> : null}</span>
                  {t.gap != null && <span style={{ color: "var(--muted)" }}>gap {t.gap.toFixed(1)}</span>}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function Requests({ data, post, busy }: { data: TniData; post: (b: Record<string, unknown>) => Promise<boolean>; busy: boolean }) {
  const router = useRouter();
  const [thr, setThr] = useState(String(data.reqThreshold));
  const [saving, setSaving] = useState(false);
  const rs = data.requestSummary;
  async function saveThreshold() {
    const v = Math.round(Number(thr));
    if (!Number.isFinite(v) || v < 1) return;
    setSaving(true);
    await fetch("/api/settings", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ reqThreshold: v }) });
    setSaving(false); router.refresh();
  }
  if (data.requests.length === 0) return <div className="emptybox">No employee development requests yet.</div>;
  const matchLabel = (r: TniData["requests"][number]) => (r.match === "gap" ? "Matches a measured gap" : r.match === "netnew" ? "Net-new" : "Individual / niche");
  return (
    <>
      <div className="anchornote"><Icon name="users" size={16} /><div><b>Employees send their own requests; the engine deduplicates them.</b> Each is consolidated into one demand item with its count and departments. Requests are a demand signal only — they never change gap severity, gap scores or the TNA ranking.</div></div>
      <div className="grid" data-cols style={{ gridTemplateColumns: "repeat(4,1fr)", marginBottom: 12 }}>
        <div className="kpi"><div className="lab">Individual requests</div><div className="val">{rs.total}</div></div>
        <div className="kpi"><div className="lab">Consolidated items</div><div className="val">{rs.consolidated}</div></div>
        <div className="kpi"><div className="lab">Candidate programmes</div><div className="val">{rs.candidates}<small> ≥ {data.reqThreshold}</small></div></div>
        <div className="kpi"><div className="lab">Matched to a measured gap</div><div className="val">{rs.matched}<small> requests</small></div></div>
      </div>
      <div style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12.5, color: "var(--muted)", marginBottom: 14 }}>
        Volume threshold for a candidate programme:
        {data.canSetThreshold ? (
          <>
            <input type="number" min={1} value={thr} onChange={(e) => setThr(e.target.value)} style={{ width: 70, fontFamily: "inherit", fontSize: 12.5, padding: "5px 8px", border: "1px solid var(--line)", borderRadius: 6 }} />
            <button className="btn ghost" disabled={saving || Number(thr) === data.reqThreshold} onClick={saveThreshold}>{saving ? "Saving…" : "Save"}</button>
          </>
        ) : <b style={{ color: "var(--ink)" }}>{data.reqThreshold} requests</b>}
      </div>
      {data.requests.map((r) => (
        <div className="reqcard" key={r.key}>
          <div className="rc-top">
            <span className="rc-n">{r.count}</span>
            <div style={{ flex: 1 }}>
              <div className="rc-nm">{r.what}{r.candidate && <span className="candchip">candidate programme</span>}</div>
              <div className="rc-sub">{r.count} requester{r.count !== 1 ? "s" : ""} across {r.departments.length} department{r.departments.length !== 1 ? "s" : ""}{r.departments.length ? ` (${r.departments.join(", ")})` : ""}{r.reason ? ` · “${r.reason}”` : ""}</div>
            </div>
            <span className={`matchtag ${r.match}`}>{matchLabel(r)}{r.match === "gap" && r.matchTo ? `: ${r.matchTo}` : ""}</span>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 10, marginTop: 9, fontSize: 12 }}>
            {r.disposition ? (
              <><span className="chip" style={{ color: "var(--pine)", borderColor: "var(--pine-200)", background: "var(--pine-050)" }}>{r.disposition}</span><span style={{ color: "var(--muted-2)" }}>by {r.decidedByName}{r.decidedAt ? ` · ${new Date(r.decidedAt).toLocaleDateString()}` : ""}</span></>
            ) : data.canDecide ? (
              <button className="btn ghost" disabled={busy} onClick={() => post({ action: "disposition", key: r.key, disposition: r.offered })}>{r.offered}</button>
            ) : <span style={{ color: "var(--muted)" }}>Awaiting disposition ({r.offered})</span>}
            {r.match === "gap" && r.matchedProgrammeId && <span style={{ color: "var(--muted)" }}>Linked to programme “{r.matchTo}”</span>}
          </div>
        </div>
      ))}
    </>
  );
}

function NonTraining({ data }: { data: TniData }) {
  const ns = data.nonTrainingSummary;
  const tone = (n: NonTrainingItem) => (n.routeClass === "Tooling" ? { c: "var(--pine)", bg: "var(--pine-050)" } : n.routeClass === "Process" ? { c: "var(--brass-700)", bg: "var(--brass-050)" } : { c: "var(--g-hi)", bg: "#fbf3f1" });
  if (data.nonTraining.length === 0) return <div className="emptybox">No non-training interventions. These appear when a confirmed focus-group theme contradicts a survey gap (process/tooling cause).</div>;
  return (
    <>
      <div className="anchornote"><Icon name="sliders" size={16} /><div><b>Not every gap is a training need.</b> These surfaced as apparent skills gaps but focus groups <b style={{ color: "var(--g-hi)" }}>contradicted</b> that reading. Each is routed to the right non-training lever by root cause.</div></div>
      <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", marginBottom: 14 }}>
        <div className="kpi" style={{ minWidth: 150 }}><div className="lab">Items flagged</div><div className="val">{ns.total}</div></div>
        {ns.byCause.map((c) => <span key={c.cause} className="pill">{c.cause} · {c.n}</span>)}
        <Link className="btn" href="/services" style={{ marginLeft: "auto" }}>Route to Edstellar OD consulting</Link>
      </div>
      <div style={{ display: "grid", gap: 12 }}>
        {data.nonTraining.map((n) => {
          const t = tone(n);
          return (
            <div className="card" key={n.themeId} style={{ marginBottom: 0, borderLeft: `3px solid ${t.c}` }}>
              <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 8 }}><span className="tag contra">Contradicts</span><span style={{ fontWeight: 600, fontSize: 14 }}>{n.name}</span><span className="crit" style={{ marginLeft: "auto", background: t.bg, color: t.c, borderColor: "var(--line)" }}>{n.rootCause}</span></div>
              {(n.surveyRead || n.fgdFinding) && <div style={{ fontSize: 12, color: "var(--muted)", marginBottom: 8 }}>{n.surveyRead && <><b>Survey read:</b> {n.surveyRead} </>}{n.fgdFinding && <><b>Focus groups:</b> {n.fgdFinding}</>}</div>}
              <div style={{ display: "grid", gridTemplateColumns: "1fr auto", gap: 12, alignItems: "center", padding: "11px 13px", background: t.bg, border: "1px solid var(--line)", borderRadius: 9 }}>
                <div><div style={{ fontSize: 10.5, fontWeight: 700, color: t.c, textTransform: "uppercase", letterSpacing: ".04em", marginBottom: 3 }}>Recommended non-training action</div><div style={{ fontSize: 12.5, color: "#33403a" }}>{n.recommendedAction}</div></div>
                <span style={{ fontSize: 12, fontWeight: 700, color: t.c, whiteSpace: "nowrap" }}>→ {n.route}</span>
              </div>
              {n.evidence && <div style={{ marginTop: 9, fontSize: 11.5, color: "var(--muted)" }}><b style={{ color: "var(--pine)" }}>Evidence:</b> &ldquo;{n.evidence}&rdquo;</div>}
            </div>
          );
        })}
      </div>
      <p style={{ color: "var(--muted-2)", fontSize: 11, marginTop: 10 }}>Held out of the training roadmap and calendar by design. Direction and root cause are facilitator judgements, AI-assisted, not computed verdicts.</p>
    </>
  );
}

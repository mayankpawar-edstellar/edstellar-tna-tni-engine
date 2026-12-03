"use client";
import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Icon } from "@/components/Icon";
import { DefaultedBadge } from "@/components/tni/Defaulted";
import type { ConsolidatedRequest, TniProgrammeRow, NetNewNeed, tniSummary, requestSummary } from "@/lib/analysis/tni";
import type { NonTrainingItem, nonTrainingSummary } from "@/lib/analysis/tna";
import { LocalDate, useLocalDate } from "@/components/common/LocalDate";
import { useT } from "@/components/i18n/I18nProvider";
import { tx } from "@/lib/i18n/config";

// Band relative to the cycle's top programme score (cut-points are configurable per engagement).
function priorityBand(score: number, maxScore: number): { t: "High" | "Medium" | "Low"; cls: string } {
  const m = Math.max(1, maxScore);
  if (score >= 0.5 * m) return { t: tx("High"), cls: "hi" };
  if (score >= 0.2 * m) return { t: tx("Medium"), cls: "mod" };
  return { t: tx("Low"), cls: "ok" };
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
  const t = useT();
  const [tab, setTab] = useState<"programmes" | "requests" | "nontraining">("programmes");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const sent = !!data.sentToRoadmapAt;
  const sentText = useLocalDate(data.sentToRoadmapAt);

  async function post(body: Record<string, unknown>) {
    setBusy(true); setErr(null);
    const res = await fetch("/api/tni", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const d = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) { setErr(d.error || t("Failed")); return false; }
    router.refresh();
    return true;
  }

  return (
    <>
      <div className="ph">
        <div><h1 className="serif">{t("TNI & Programmes")}</h1><p>{t("Individual needs and employee requests, deduplicated into programme demand.")}</p></div>
        <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
          {data.canGenerate && <button className="btn ghost" disabled={busy} onClick={() => post({ action: "generate" })}>{busy ? t("Working…") : data.programmes.length ? t("Regenerate programmes") : t("Generate programmes")}</button>}
          {data.canDecide && data.programmes.length > 0 && <a className="btn ghost" href="/api/tni/export"><Icon name="file" size={14} style={{ verticalAlign: -2, marginRight: 5 }} />{t("Export TNI")}</a>}
          {sent ? (
            <>
              <span className="chip" title={t("Sent {date}", { date: sentText })}>{t("Sent to roadmap")}</span>
              <Link className="btn" href="/roadmap">{t("Go to roadmap ›")}</Link>
            </>
          ) : data.canDecide && <button className="btn" disabled={busy || data.programmes.length === 0} onClick={() => post({ action: "sendToRoadmap" })}>{t("Send to roadmap")}</button>}
        </div>
      </div>
      {err && <div className="login-error" style={{ marginBottom: 12 }}>{err}</div>}
      <div className="tabs">
        <button className={tab === "programmes" ? "on" : ""} onClick={() => setTab("programmes")}>{t("Programmes ({n})", { n: data.programmes.length })}</button>
        <button className={tab === "requests" ? "on" : ""} onClick={() => setTab("requests")}>{t("Employee requests ({n})", { n: data.requests.length })}</button>
        <button className={tab === "nontraining" ? "on" : ""} onClick={() => setTab("nontraining")}>{t("Non-training interventions ({n})", { n: data.nonTraining.length })}</button>
      </div>
      {tab === "programmes" ? <Programmes data={data} /> : tab === "requests" ? <Requests data={data} post={post} busy={busy} /> : <NonTraining data={data} />}
    </>
  );
}

function Programmes({ data }: { data: TniData }) {
  const t = useT();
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
        <div className="emptybox">{t("No programmes yet. Click “Generate programmes” to cluster the ranked needs into demand items.")}</div>
      ) : (
        <>
          <div className="grid" data-cols style={{ gridTemplateColumns: "repeat(4,1fr)", marginBottom: 10 }}>
            <div className="kpi"><div className="lab">{t("Needs consolidated")}</div><div className="val">{s.consolidated}</div></div>
            <div className="kpi"><div className="lab">{t("Duplicates merged")}</div><div className="val">{s.merged}</div></div>
            <div className="kpi"><div className="lab">{t("Programmes formed")}</div><div className="val">{s.programmes}</div></div>
            <div className="kpi"><div className="lab">{t("Net-new (provisional)")}</div><div className="val">{s.netNew}</div></div>
          </div>
          <p style={{ fontSize: 11.5, color: "var(--muted)", margin: "0 0 14px" }}>{t("{consolidated} needs consolidated − {merged} duplicates merged = {deduplicated} deduplicated needs behind {programmes} programmes. Same-person self + manager signals are merged first, then many people with the same need are clustered.", { consolidated: s.consolidated, merged: s.merged, deduplicated: s.deduplicated, programmes: s.programmes })}</p>
          <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 12 }}>
            <div className="anchornote" style={{ flex: 1, margin: 0 }}><div><b>{t("Programme demand items.")}</b> {t("Ranked exactly as the TNA: priority = severity × criticality weight × headcount. Audience cohorts survive the merge. Items below 60% response coverage are low confidence and excluded from spend.")}</div></div>
            <div className="sel" style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 12 }}><label style={{ color: "var(--muted)" }}>{t("Sort")}</label>
              <select value={sort} onChange={(e) => setSort(e.target.value as typeof sort)} style={{ fontFamily: "inherit", fontSize: 12.5, padding: "6px 9px", border: "1px solid var(--line)", borderRadius: 7, background: "#fff" }}>
                <option value="priority">{t("Priority")}</option><option value="headcount">{t("Headcount")}</option><option value="criticality">{t("Criticality")}</option>
              </select>
            </div>
          </div>
          {sorted.map((p) => <ProgrammeCard key={p.id} p={p} maxPriority={Math.max(1, ...data.programmes.map((x) => x.priority))} open={open === p.id} toggle={() => setOpen(open === p.id ? null : p.id)} />)}
        </>
      )}

      {data.netNew.length > 0 && (
        <div className="card pad0" style={{ marginTop: 18 }}>
          <div style={{ padding: "14px 20px", borderBottom: "1px solid var(--line)" }}>
            <h3 style={{ fontSize: 14 }}>{t("Net-new needs")} <span style={{ fontWeight: 400, color: "var(--muted)", fontSize: 12 }}>{t("— provisional · not ranked, not sent to the roadmap and not scheduled until the framework amendment is accepted")}</span></h3>
          </div>
          <table><thead><tr><th>{t("Need")}</th><th>{t("Domain")}</th><th>{t("Facilitator severity")}</th><th>{t("Approximate audience")}</th><th>{t("Status")}</th></tr></thead>
            <tbody>{data.netNew.map((n) => (
              <tr key={n.themeId}><td style={{ fontWeight: 600 }}>{n.name} <span className="tag extend">{t("Extends")}</span></td><td>{n.domain ?? "—"}</td><td>{t(n.severity)}</td><td style={{ fontSize: 12.5, color: "var(--muted)" }}>{n.audience}</td><td><span className="chip">{t("routed to framework")}</span></td></tr>
            ))}</tbody></table>
        </div>
      )}
    </>
  );
}

function ProgrammeCard({ p, maxPriority, open, toggle }: { p: TniProgrammeRow; maxPriority: number; open: boolean; toggle: () => void }) {
  const t = useT();
  const band = priorityBand(p.priority, maxPriority);
  const sc = p.sourceCounts;
  const srcColor: Record<string, string> = { Self: "var(--pine)", Manager: "var(--brass-700)", FGD: "var(--g-hi)" };
  return (
    <div className="prog-card">
      <div className="pc-top">
        <span style={{ fontFamily: "'Fraunces',serif", fontWeight: 600, fontSize: 18, color: "var(--muted-2)", minWidth: 30 }}>#{p.rank}</span>
        <div style={{ flex: 1 }}>
          <div className="pc-nm">{p.name} <span className={`kindtag ${p.itemType}`}>{t(p.itemType)}</span>{p.lowConfidence && <span className="chip" style={{ marginLeft: 8, color: "var(--g-hi)", borderColor: "var(--g-hi)" }} title={t("Below 60% response coverage — low confidence; excluded from spend")}>{t("low confidence · {n}%", { n: p.coverage })}</span>}</div>
          <div className="pc-meta">{[p.domain, t("target L{n}", { n: p.targetLevel }), p.interventionType ? t(p.interventionType) : p.interventionType].filter(Boolean).join(" · ")}</div>
        </div>
        <span className={`sev ${band.cls}`}>{t(band.t)}</span>
        <span className="crit" style={p.criticality !== "C1" ? greyCrit : {}}>{p.criticality}</span>{p.criticalityDefaulted && <DefaultedBadge what="criticality" />}
        <span className="pill">{t("{n} people", { n: p.headcount })}</span>
      </div>
      <div style={{ display: "flex", alignItems: "center", gap: 12, marginTop: 10 }}>
        <div style={{ flex: 1, height: 6, borderRadius: 4, background: "#eef1ee", overflow: "hidden" }} title={t("Relative priority (share of the top programme's score)")}><i style={{ display: "block", height: "100%", width: `${Math.round((p.priority / maxPriority) * 100)}%`, background: band.cls === "hi" ? "var(--g-hi)" : band.cls === "mod" ? "var(--g-mod)" : "var(--g-ok)" }} /></div>
        <span style={{ fontSize: 12, color: "#33403a", whiteSpace: "nowrap", fontVariantNumeric: "tabular-nums" }} title={t("severity × criticality weight × headcount = score")}><b>{p.calculation}</b></span>
      </div>
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 6, marginTop: 9 }}>
        {p.cohorts.map((c) => <span key={c.dept} className="cohort">{c.dept}{c.n ? ` · ${c.n}` : ""}</span>)}
        <button className="expandbtn" onClick={toggle}>{open ? t("Hide deduplication detail") : t("Deduplication detail ›")}</button>
      </div>
      {open && (
        <div style={{ marginTop: 12, borderTop: "1px solid var(--line-2)", paddingTop: 12, display: "grid", gridTemplateColumns: "minmax(0,1fr) minmax(0,1.4fr)", gap: 14 }}>
          <div>
            <div style={{ fontSize: 9.5, fontWeight: 700, color: "var(--brass)", letterSpacing: ".05em", textTransform: "uppercase", marginBottom: 6 }}>{t("Source counts")}</div>
            <div style={{ fontSize: 12.5, color: "#33403a", display: "grid", gap: 3 }}>
              <span><b>{sc.self}</b> {t("self ratings")}</span><span><b>{sc.manager}</b> {t("manager ratings")}</span><span><b>{sc.fgd}</b> {t("focus-group themes")}</span>
              <span style={{ marginTop: 4 }}><b>{sc.collapsed}</b> {t("signals collapsed into one programme ({n} people)", { n: sc.people })}</span>
            </div>
            <div style={{ fontSize: 9.5, fontWeight: 700, color: "var(--brass)", letterSpacing: ".05em", textTransform: "uppercase", margin: "12px 0 6px" }}>{t("Audience cohorts")}</div>
            <table style={{ fontSize: 12 }}><tbody>{p.cohorts.map((c) => <tr key={c.dept}><td>{c.dept}</td><td style={{ textAlign: "right" }}>{c.n}</td></tr>)}</tbody></table>
          </div>
          <div>
            <div style={{ fontSize: 9.5, fontWeight: 700, color: "var(--brass)", letterSpacing: ".05em", textTransform: "uppercase", marginBottom: 6 }}>{t("Trace to constituent needs")}</div>
            <div style={{ maxHeight: 220, overflowY: "auto", fontSize: 12 }}>
              {p.trace.length === 0 ? <div style={{ color: "var(--muted)" }}>{t("No trace recorded — regenerate programmes.")}</div> : p.trace.map((tr, i) => (
                <div key={i} style={{ display: "flex", gap: 8, alignItems: "center", padding: "3px 0", borderBottom: "1px solid var(--line-2)" }}>
                  <span style={{ fontSize: 10, fontWeight: 700, color: srcColor[tr.source], minWidth: 54 }}>{t(tr.source)}</span>
                  <span style={{ flex: 1 }}>{tr.employee}{tr.department ? <span style={{ color: "var(--muted-2)" }}> · {tr.department}</span> : null}</span>
                  {tr.gap != null && <span style={{ color: "var(--muted)" }}>{t("gap {n}", { n: tr.gap.toFixed(1) })}</span>}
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
  const t = useT();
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
  if (data.requests.length === 0) return <div className="emptybox">{t("No employee development requests yet.")}</div>;
  const matchLabel = (r: TniData["requests"][number]) => (r.match === "gap" ? t("Matches a measured gap") : r.match === "netnew" ? t("Net-new") : t("Individual / niche"));
  return (
    <>
      <div className="anchornote"><Icon name="users" size={16} /><div><b>{t("Employees send their own requests; the engine deduplicates them.")}</b> {t("Each is consolidated into one demand item with its count and departments. Requests are a demand signal only — they never change gap severity, gap scores or the TNA ranking.")}</div></div>
      <div className="grid" data-cols style={{ gridTemplateColumns: "repeat(4,1fr)", marginBottom: 12 }}>
        <div className="kpi"><div className="lab">{t("Individual requests")}</div><div className="val">{rs.total}</div></div>
        <div className="kpi"><div className="lab">{t("Consolidated items")}</div><div className="val">{rs.consolidated}</div></div>
        <div className="kpi"><div className="lab">{t("Candidate programmes")}</div><div className="val">{rs.candidates}<small> ≥ {data.reqThreshold}</small></div></div>
        <div className="kpi"><div className="lab">{t("Matched to a measured gap")}</div><div className="val">{rs.matched}<small> {t("requests")}</small></div></div>
      </div>
      <div style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12.5, color: "var(--muted)", marginBottom: 14 }}>
        {t("Volume threshold for a candidate programme:")}
        {data.canSetThreshold ? (
          <>
            <input type="number" min={1} value={thr} onChange={(e) => setThr(e.target.value)} style={{ width: 70, fontFamily: "inherit", fontSize: 12.5, padding: "5px 8px", border: "1px solid var(--line)", borderRadius: 6 }} />
            <button className="btn ghost" disabled={saving || Number(thr) === data.reqThreshold} onClick={saveThreshold}>{saving ? t("Saving…") : t("Save")}</button>
          </>
        ) : <b style={{ color: "var(--ink)" }}>{t("{n} requests", { n: data.reqThreshold })}</b>}
      </div>
      {data.requests.map((r) => (
        <div className="reqcard" key={r.key}>
          <div className="rc-top">
            <span className="rc-n">{r.count}</span>
            <div style={{ flex: 1 }}>
              <div className="rc-nm">{r.what}{r.candidate && <span className="candchip">{t("candidate programme")}</span>}</div>
              <div className="rc-sub">{r.count !== 1 ? t("{n} requesters", { n: r.count }) : t("1 requester")} {r.departments.length !== 1 ? t("across {n} departments", { n: r.departments.length }) : t("across 1 department")}{r.departments.length ? ` (${r.departments.join(", ")})` : ""}{r.reason ? ` · “${r.reason}”` : ""}</div>
            </div>
            <span className={`matchtag ${r.match}`}>{matchLabel(r)}{r.match === "gap" && r.matchTo ? `: ${r.matchTo}` : ""}</span>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 10, marginTop: 9, fontSize: 12 }}>
            {r.disposition ? (
              <><span className="chip" style={{ color: "var(--pine)", borderColor: "var(--pine-200)", background: "var(--pine-050)" }}>{t(r.disposition)}</span><span style={{ color: "var(--muted-2)" }}>{t("by {name}", { name: r.decidedByName })}{r.decidedAt ? <> · <LocalDate iso={r.decidedAt} mode="date" /></> : ""}</span></>
            ) : data.canDecide ? (
              <button className="btn ghost" disabled={busy} onClick={() => post({ action: "disposition", key: r.key, disposition: r.offered })}>{t(r.offered)}</button>
            ) : <span style={{ color: "var(--muted)" }}>{t("Awaiting disposition ({offered})", { offered: t(r.offered) })}</span>}
            {r.match === "gap" && r.matchedProgrammeId && <span style={{ color: "var(--muted)" }}>{t("Linked to programme “{name}”", { name: r.matchTo })}</span>}
          </div>
        </div>
      ))}
    </>
  );
}

function NonTraining({ data }: { data: TniData }) {
  const t = useT();
  const ns = data.nonTrainingSummary;
  const tone = (n: NonTrainingItem) => (n.routeClass === "Tooling" ? { c: "var(--pine)", bg: "var(--pine-050)" } : n.routeClass === "Process" ? { c: "var(--brass-700)", bg: "var(--brass-050)" } : { c: "var(--g-hi)", bg: "#fbf3f1" });
  if (data.nonTraining.length === 0) return <div className="emptybox">{t("No non-training interventions. These appear when a confirmed focus-group theme contradicts a survey gap (process/tooling cause).")}</div>;
  return (
    <>
      <div className="anchornote"><Icon name="sliders" size={16} /><div><b>{t("Not every gap is a training need.")}</b> {t("These surfaced as apparent skills gaps but focus groups")} <b style={{ color: "var(--g-hi)" }}>{t("contradicted")}</b> {t("that reading. Each is routed to the right non-training lever by root cause.")}</div></div>
      <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", marginBottom: 14 }}>
        <div className="kpi" style={{ minWidth: 150 }}><div className="lab">{t("Items flagged")}</div><div className="val">{ns.total}</div></div>
        {ns.byCause.map((c) => <span key={c.cause} className="pill">{t(c.cause)} · {c.n}</span>)}
        <Link className="btn" href="/services" style={{ marginLeft: "auto" }}>{t("Route to Edstellar OD consulting")}</Link>
      </div>
      <div style={{ display: "grid", gap: 12 }}>
        {data.nonTraining.map((n) => {
          const tn = tone(n);
          return (
            <div className="card" key={n.themeId} style={{ marginBottom: 0, borderLeft: `3px solid ${tn.c}` }}>
              <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 8 }}><span className="tag contra">{t("Contradicts")}</span><span style={{ fontWeight: 600, fontSize: 14 }}>{n.name}</span><span className="crit" style={{ marginLeft: "auto", background: tn.bg, color: tn.c, borderColor: "var(--line)" }}>{t(n.rootCause)}</span></div>
              {(n.surveyRead || n.fgdFinding) && <div style={{ fontSize: 12, color: "var(--muted)", marginBottom: 8 }}>{n.surveyRead && <><b>{t("Survey read:")}</b> {n.surveyRead} </>}{n.fgdFinding && <><b>{t("Focus groups:")}</b> {n.fgdFinding}</>}</div>}
              <div style={{ display: "grid", gridTemplateColumns: "1fr auto", gap: 12, alignItems: "center", padding: "11px 13px", background: tn.bg, border: "1px solid var(--line)", borderRadius: 9 }}>
                <div><div style={{ fontSize: 10.5, fontWeight: 700, color: tn.c, textTransform: "uppercase", letterSpacing: ".04em", marginBottom: 3 }}>{t("Recommended non-training action")}</div><div style={{ fontSize: 12.5, color: "#33403a" }}>{t(n.recommendedAction)}</div></div>
                <span style={{ fontSize: 12, fontWeight: 700, color: tn.c, whiteSpace: "nowrap" }}>→ {t(n.route)}</span>
              </div>
              {n.evidence && <div style={{ marginTop: 9, fontSize: 11.5, color: "var(--muted)" }}><b style={{ color: "var(--pine)" }}>{t("Evidence:")}</b> &ldquo;{n.evidence}&rdquo;</div>}
            </div>
          );
        })}
      </div>
      <p style={{ color: "var(--muted-2)", fontSize: 11, marginTop: 10 }}>{t("Held out of the training roadmap and calendar by design. Direction and root cause are facilitator judgements, AI-assisted, not computed verdicts.")}</p>
    </>
  );
}

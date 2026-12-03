"use client";
import { useState } from "react";
import { Icon } from "@/components/Icon";
import { GapBandChip } from "@/components/common/GapUi";
import { INTERVENTIONS, levelWithName } from "@/lib/rules";
import type { PathPayload, PathStepView } from "@/components/paths/pathData";
import { useT } from "@/components/i18n/I18nProvider";
import { tx } from "@/lib/i18n/config";

export interface PathsData {
  fixed: boolean;
  employees: { id: string; name: string; role: string; dept: string }[];
  selectedId: string;
  aiConfigured: boolean;
  aiMode: string; // BRD §10.4 deployment mode
  aiControl: "Accept" | "Modify" | "Manual"; // effective control for "Learning-path generation"
  /** Manager for their team (paths.edit E): Accept / Modify / Manual. */
  canEdit: boolean;
  /** Generate / Regenerate (paths.edit E). */
  canGenerate: boolean;
  /** Employee on their own path: may propose a change (decision 8). */
  canPropose: boolean;
  /** §11.4: hide the anchored current level and exact gap (show self, required, band). */
  restricted: boolean;
  topGaps: number;
  path: PathPayload;
}

type Vals = { intervention?: string; targetLevel?: number; quarter?: string };
const QUARTERS = ["Q1", "Q2", "Q3", "Q4"];
const STATUS_LABEL: Record<string, string> = { unreviewed: tx("un-reviewed"), accept: tx("accepted"), modify: tx("modified"), manual: tx("planned by hand") };
const KIND_LABEL: Record<string, string> = { skill: tx("skill"), competency: tx("competency") };

export function PathsClient({ data }: { data: PathsData }) {
  const t = useT();
  const [empId, setEmpId] = useState(data.selectedId);
  const [path, setPath] = useState<PathPayload>(data.path);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [proposing, setProposing] = useState<string | null>(null);
  const [draft, setDraft] = useState<Vals>({});
  const emp = data.employees.find((e) => e.id === empId);
  const steps = path.steps;

  async function loadSteps(id: string) {
    const res = await fetch(`/api/paths?employeeId=${id}`);
    const d = await res.json();
    if (res.ok) setPath(d as PathPayload); else setErr(d.error || t("Failed to load"));
  }
  async function selectEmp(id: string) { setEmpId(id); setEditing(null); setProposing(null); await loadSteps(id); }

  // Regenerate is unavailable in No-AI mode (and when the step is set to Manual) — every step is Manual.
  const aiOff = data.aiControl === "Manual";
  async function generate(mode: "ai" | "manual" = "ai") {
    setBusy(true); setErr(null);
    const res = await fetch("/api/paths/generate", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ employeeId: empId, mode }) });
    const d = await res.json();
    setBusy(false);
    if (!res.ok) { setErr(d.error || t("Failed")); return; }
    await loadSteps(empId);
  }
  async function patch(stepId: string, body: Record<string, unknown>) {
    setErr(null);
    const res = await fetch("/api/paths/step", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ stepId, ...body }) });
    if (!res.ok) { const d = await res.json().catch(() => ({})); setErr(d.error || t("Failed")); }
    await loadSteps(empId);
  }

  const sel: React.CSSProperties = { fontFamily: "inherit", fontSize: 12, padding: "5px 8px", border: "1px solid var(--line)", borderRadius: 6, background: "#fff", cursor: "pointer" };
  const over = path.daysUsed > path.capacityDays;
  const modeLabel = aiOff ? (data.aiMode === "No-AI" ? t("No-AI") : t("Manual")) : `${t(data.aiMode)} · ${t(data.aiControl)}`;

  // Editor shared by Modify (saved immediately) and Propose (sent as a pending proposal).
  const editor = (s: PathStepView, onChange: (v: Vals) => void, value: Vals) => (
    <>
      <select style={sel} value={value.intervention ?? s.intervention} onChange={(e) => onChange({ intervention: e.target.value })}>{INTERVENTIONS.map((o) => <option key={o} value={o}>{t(o)}</option>)}</select>
      <select style={sel} value={value.targetLevel ?? s.targetLevel} onChange={(e) => onChange({ targetLevel: Number(e.target.value) })}>{[1, 2, 3, 4].map((o) => <option key={o} value={o}>L{o}</option>)}</select>
      <select style={sel} value={value.quarter ?? s.quarter ?? "Q1"} onChange={(e) => onChange({ quarter: e.target.value })}>{QUARTERS.map((o) => <option key={o}>{o}</option>)}</select>
    </>
  );

  return (
    <>
      <div className="ph"><div><h1 className="serif">{t("Learning Paths")}</h1><p>{t("AI-personalised, sequenced learning paths per employee — prerequisites first, paced against available training capacity. Each step is Accept / Modify / Manual.")}</p></div>
        <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
          <span className={`chip ${aiOff ? "" : "brass"}`} title={t("AI review mode for learning-path generation (AI & Deployment)")}><Icon name="cpu" size={12} style={{ verticalAlign: -2, marginRight: 4 }} />{t("AI review: {mode}", { mode: modeLabel })}</span>
          {data.canGenerate && (aiOff ? (
            <button className="btn" disabled={busy} onClick={() => generate("manual")}>{busy ? t("Building…") : steps.length ? t("Rebuild manual path") : t("Build manual path")}</button>
          ) : (
            <>
              <button className="btn ghost" disabled={busy} onClick={() => generate("manual")}>{t("Manual path")}</button>
              <button className="btn" disabled={busy || !data.aiConfigured} onClick={() => generate("ai")}><Icon name="cpu" size={14} style={{ verticalAlign: -2, marginRight: 5 }} />{busy ? t("Sequencing…") : steps.length ? t("Regenerate path") : t("Generate path")}</button>
            </>
          ))}
        </div>
      </div>
      {data.canGenerate && aiOff && <div className="anchornote" style={{ marginBottom: 12 }}><div><b>{t("AI disabled for this step.")}</b> {data.aiMode === "No-AI" ? t("The cycle runs in No-AI mode, so Regenerate is unavailable — paths are built by rule (top {n} gaps by priority, prerequisites first, paced against capacity) and every step is Manual. A rebuild keeps modified steps.", { n: data.topGaps }) : t("Learning-path generation is set to Manual on the AI & Deployment page — paths are built by rule (top {n} gaps by priority, prerequisites first, paced against capacity) and every step is Manual. A rebuild keeps modified steps.", { n: data.topGaps })}</div></div>}
      {data.canGenerate && !aiOff && !data.aiConfigured && <div className="anchornote" style={{ marginBottom: 12 }}><div><b>{t("No model endpoint configured for {mode} mode.", { mode: t(data.aiMode) })}</b> {t("Configure it on the AI & Deployment page, or build a manual path.")}</div></div>}
      {!data.canGenerate && !data.canPropose && <div className="anchornote" style={{ marginBottom: 12 }}><div><b>{t("View only.")}</b> {t("The employee's manager reviews and accepts or modifies each step.")}</div></div>}
      {err && <div className="login-error" style={{ marginBottom: 12 }}>{err}</div>}

      {!data.fixed && (
        <div className="filters"><div className="sel"><label>{t("Employee")}</label><select value={empId} onChange={(e) => selectEmp(e.target.value)}>{data.employees.map((e) => <option key={e.id} value={e.id}>{e.name} · {e.role}</option>)}</select></div></div>
      )}

      {emp && (
        <div className="card" style={{ marginBottom: 14 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 14, flexWrap: "wrap" }}>
            <div style={{ flex: 1 }}>
              <div style={{ fontWeight: 600, fontSize: 15 }}>{steps.length ? t("{n}-step path to close {gaps} prioritised gaps", { n: steps.length, gaps: path.gapCount }) : t("No path yet")}</div>
              <div style={{ fontSize: 12.5, color: "var(--muted)" }}>{emp.name} · {emp.role} · {emp.dept}</div>
            </div>
            <div style={{ minWidth: 220 }}>
              <div style={{ fontSize: 12, color: over ? "var(--g-hi)" : "var(--muted)", marginBottom: 4 }}><b style={{ color: over ? "var(--g-hi)" : "var(--ink)" }}>{path.daysUsed}</b> {t("of {n} training days used", { n: path.capacityDays })}{over ? ` · ${t("over capacity")}` : ""}</div>
              <div style={{ height: 6, borderRadius: 4, background: "#eef1ee", overflow: "hidden" }}><i style={{ display: "block", height: "100%", width: `${Math.min(100, Math.round((path.daysUsed / Math.max(1, path.capacityDays)) * 100))}%`, background: over ? "var(--g-hi)" : "var(--pine)" }} /></div>
            </div>
          </div>
          {over && <div style={{ fontSize: 11.5, color: "var(--g-hi)", marginTop: 8 }}>{t("Steps beyond the {n}-day capacity are flagged and spill to the next quarter.", { n: path.capacityDays })}</div>}
        </div>
      )}

      {steps.length === 0 ? (
        <div className="emptybox">{t("No path yet.")} {data.canGenerate ? (aiOff ? t("Click “Build manual path” to sequence this person’s top gaps by rule.") : t("Click “Generate path” to sequence this person’s top gaps with AI, or build a manual path.")) : t("The manager generates the path.")}</div>
      ) : (
        <div className="stepflow">
          {steps.map((s, i) => (
            <div className="step" key={s.id}>
              <div className="dotcol"><div className="num">{i + 1}</div>{i < steps.length - 1 && <div className="line" />}</div>
              <div className="body">
                <div className="st-nm">
                  {s.title} <span className={`kindtag ${s.kind}`}>{t(KIND_LABEL[s.kind] ?? s.kind)}</span>
                  {s.prerequisiteOrder != null && <span className="pre" style={{ marginLeft: 8 }}>{t("builds on step {n}", { n: s.prerequisiteOrder })}</span>}
                  {s.prerequisite && <span className="pre" style={{ marginLeft: 8 }}>{t("prerequisite")}</span>}
                  {s.isModified && <span className="customtag">{t("modified")}</span>}
                  {s.status === "manual" && <span className="customtag" style={{ color: "var(--brass-700)", background: "var(--brass-050)", borderColor: "var(--brass-200)" }}>{t("planned by hand")}</span>}
                  {s.overCapacity && <span className="customtag" style={{ color: "var(--g-hi)", background: "#fbf3f1", borderColor: "#f0cfc6" }} title={t("Beyond available training days — spills to the next quarter")}>{t("over capacity")}</span>}
                </div>
                <div className="st-meta">
                  <span>{s.itemName}</span>
                  {data.restricted ? (
                    <><span className="lvlbadge">{t("self {level} · required L{n}", { level: s.self != null ? levelWithName(s.self) : "—", n: s.targetLevel })}</span>{s.gap != null && <GapBandChip gap={s.gap} />}</>
                  ) : (
                    <span className="lvlbadge">{levelWithName(s.currentLevel)} → L{s.targetLevel}</span>
                  )}
                  {editing === s.id ? (
                    <>
                      {editor(s, (v) => patch(s.id, v), {})}
                      <button className="expandbtn" onClick={() => setEditing(null)}>{t("Done")}</button>
                    </>
                  ) : proposing === s.id ? (
                    <>
                      {editor(s, (v) => setDraft((d) => ({ ...d, ...v })), draft)}
                      <button className="btn ghost" disabled={!Object.keys(draft).length} onClick={async () => { await patch(s.id, { propose: draft }); setProposing(null); setDraft({}); }}>{t("Send proposal")}</button>
                      <button className="expandbtn" onClick={() => { setProposing(null); setDraft({}); }}>{t("Cancel")}</button>
                    </>
                  ) : (
                    <><span className="pill">{t(s.intervention)}</span><span className="pill">{s.durationDays === 1 ? t("1 day") : t("{n} days", { n: s.durationDays })}</span><span className="pill">{s.quarter ?? "—"}</span><span style={{ fontSize: 11, color: "var(--muted-2)" }}>{t(STATUS_LABEL[s.status] ?? s.status)}</span></>
                  )}
                </div>
                {s.proposal && s.proposal.status === "pending" && (
                  <div style={{ marginTop: 8, fontSize: 12, padding: "7px 10px", border: "1px dashed var(--brass-200)", background: "var(--brass-050)", borderRadius: 7, display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                    <span><b>{s.proposal.by ? t("Proposed by {name}:", { name: s.proposal.by }) : t("Proposed:")}</b> {[s.proposal.values.intervention ? t(s.proposal.values.intervention) : null, s.proposal.values.targetLevel ? `L${s.proposal.values.targetLevel}` : null, s.proposal.values.quarter].filter(Boolean).join(" · ")} — {t("pending manager review")}</span>
                    {data.canEdit && <><button className="btn ghost" onClick={() => patch(s.id, { proposal: "accept" })}>{t("Accept")}</button><button className="expandbtn" style={{ marginLeft: 0 }} onClick={() => patch(s.id, { proposal: "reject" })}>{t("Reject")}</button></>}
                  </div>
                )}
                {s.proposal && s.proposal.status !== "pending" && data.canPropose && <div style={{ marginTop: 6, fontSize: 11.5, color: "var(--muted)" }}>{t("Your last proposal was {status}.", { status: t(s.proposal.status) })}</div>}
                {data.canEdit && editing !== s.id && (
                  <div className="control3" style={{ marginTop: 8, marginLeft: 0 }}>
                    <span className={s.status === "accept" ? "a" : ""} style={{ cursor: "pointer" }} onClick={() => patch(s.id, { status: "accept" })}>{t("Accept")}</span>
                    <span className={s.status === "modify" ? "a" : ""} style={{ cursor: "pointer" }} onClick={() => setEditing(s.id)}>{t("Modify")}</span>
                    <span className={s.status === "manual" ? "a" : ""} style={{ cursor: "pointer" }} onClick={() => patch(s.id, { status: "manual" })}>{t("Manual")}</span>
                  </div>
                )}
                {data.canPropose && proposing !== s.id && s.proposal?.status !== "pending" && (
                  <button className="expandbtn" style={{ marginLeft: 0, marginTop: 6 }} onClick={() => { setProposing(s.id); setDraft({}); }}>{t("Propose a change")}</button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
      {steps.length > 0 && <p style={{ color: "var(--muted-2)", fontSize: 11.5, marginTop: 10 }}>{t("Abstract sequence — skills/competencies with an intervention per step, not named courses. Prerequisites come from the framework taxonomy (same domain, lower level first). AI-generated (or rule-built in Manual) and human-reviewable; edits protected by is_modified and kept on Regenerate.")}</p>}
    </>
  );
}

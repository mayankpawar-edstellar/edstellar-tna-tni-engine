"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  AI_MODES, AI_STEPS, AI_STEP_META, AI_MODE_DETAIL, AI_MODE_SUMMARY, CONTROL_LABEL, effectiveControl, modeImpact,
  type AiControl, type AiMode, type AiStep, type AiStepSetting,
} from "@/lib/ai/steps";
import type { AiIncident } from "@/lib/ai/governance";
import { IncidentLog } from "@/components/ai/IncidentLog";
import { useT } from "@/components/i18n/I18nProvider";
import { tx, type TFn } from "@/lib/i18n/config";

export interface AiData {
  canEdit: boolean; // Programme Admin
  canApprove: boolean; // HR Head — approves a mode change after survey deploy
  mode: AiMode;
  pending: { mode: AiMode; by: string } | null;
  deployed: boolean; // survey deployed → mode change needs HR Head approval
  steps: Record<AiStep, AiStepSetting>;
  endpoints: Record<AiMode, { configured: boolean; model: string | null }>;
  audit: { id: string; step: string; action: string; detail: string; by: string; when: string }[];
  /** Zero data retention agreed with Anthropic (AI_ZDR_CONFIRMED=true) — never assumed. */
  zdr: boolean;
  incidents: AiIncident[];
  canResolve: boolean;
}

const ENV_HINT: Record<AiMode, string> = {
  "Standard": "ANTHROPIC_API_KEY",
  "Private AI": tx("PRIVATE_AI_BASE_URL (Bedrock / Vertex gateway in your tenancy) · optional PRIVATE_AI_API_KEY, PRIVATE_AI_MODEL"),
  "Air-gapped": tx("AIRGAP_BASE_URL (self-hosted, Anthropic-compatible Messages endpoint) · optional AIRGAP_API_KEY, AIRGAP_MODEL"),
  "No-AI": "—",
};
const MODE_LABEL: Record<AiMode, string> = { "Standard": tx("Standard"), "Private AI": tx("Private AI"), "Air-gapped": tx("Air-gapped"), "No-AI": tx("No-AI") };
const CONTROLS = Object.keys(CONTROL_LABEL) as AiControl[];
const label = (s: AiStep, t: TFn) => t(AI_STEP_META[s].label);
// Audit-trail action values (compared in code); translated only for display.
const AUDIT_ACTION: Record<string, string> = { Accept: tx("Accept"), Modify: tx("Modify"), Manual: tx("Manual"), Config: tx("Config") };

export function AiClient({ data }: { data: AiData }) {
  const router = useRouter();
  const t = useT();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [sel, setSel] = useState<AiMode>(data.pending?.mode ?? data.mode); // mode being inspected in the selector
  const [reason, setReason] = useState("");
  const noAI = data.mode === "No-AI";
  const md = AI_MODE_DETAIL[sel];
  const impact = modeImpact(sel);
  const ep = data.endpoints[sel];

  async function save(body: Record<string, unknown>, okNote?: string) {
    setBusy(true); setErr(null); setNote(null);
    const res = await fetch("/api/ai", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const d = await res.json().catch(() => ({} as { error?: string; pending?: boolean }));
    setBusy(false);
    if (!res.ok) { setErr(d.error || t("Couldn't save (HTTP {status}).", { status: res.status })); return; }
    if (d.pending) setNote(t("Sent to the HR Head for approval — the survey is already deployed, so the current mode stays in force until approved."));
    else if (okNote) setNote(okNote);
    router.refresh();
  }

  return (
    <>
      <div className="ph"><div><h1>{t("AI & deployment")}</h1><p>{t("Where the model runs, how each governed AI step behaves, and the audit trail. Every AI output is a draft a human acts on; No-AI mode turns everything manual.")} <a href="/ai-notice" style={{ color: "var(--pine)", fontWeight: 600 }}>{t("Employee AI notice ›")}</a></p></div></div>
      {err && <div className="login-error" style={{ marginBottom: 12 }}>{t(err)}</div>}
      {note && <div className="anchornote" style={{ marginBottom: 12 }}><div>{note}</div></div>}
      {!data.canEdit && <div className="anchornote" style={{ marginBottom: 14 }}><div>{t("View only — only the Programme Admin changes the deployment mode and per-step settings.")}{data.canApprove ? " " + t("As HR Head you approve a mode change requested after the survey is deployed.") : ""}</div></div>}

      {data.pending && (
        <div className="anchornote" style={{ marginBottom: 14, background: "var(--brass-050)", borderColor: "var(--brass-200)", color: "var(--brass-700)" }}>
          <div style={{ flex: 1 }}>
            <b>{t("Mode change awaiting HR Head approval:")}</b> {t("{from} → {to} (requested by {by}). The survey is deployed, so {from} stays in force until the HR Head decides.", { from: t(MODE_LABEL[data.mode]), to: t(MODE_LABEL[data.pending.mode]), by: data.pending.by })}
          </div>
          {data.canApprove && (
            <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
              <input placeholder={t("Reason (optional)")} value={reason} onChange={(e) => setReason(e.target.value)} style={{ fontFamily: "inherit", fontSize: 12, padding: "6px 9px", border: "1px solid var(--line)", borderRadius: 7, width: 170 }} />
              <button className="btn" disabled={busy} onClick={() => save({ decision: "approve", reason: reason || undefined }, t("Approved — deployment mode is now {mode}.", { mode: t(MODE_LABEL[data.pending!.mode]) }))}>{t("Approve")}</button>
              <button className="btn ghost" disabled={busy} onClick={() => save({ decision: "reject", reason: reason || undefined }, t("Rejected — the mode is unchanged."))}>{t("Reject")}</button>
            </div>
          )}
          {data.canEdit && <button className="btn ghost" disabled={busy} onClick={() => save({ cancelPending: true }, t("Request withdrawn."))}>{t("Withdraw request")}</button>}
        </div>
      )}

      <h3 style={{ margin: "0 0 12px" }}>{t("Deployment mode")}</h3>
      <div className="grid" data-cols style={{ gridTemplateColumns: "repeat(4,1fr)", marginBottom: 16 }}>
        {AI_MODES.map((m) => (
          <div key={m} className={`modecard ${sel === m ? "on" : ""}`} style={{ borderStyle: data.pending?.mode === m ? "dashed" : undefined }} onClick={() => setSel(m)}>
            <h4>{t(MODE_LABEL[m])}{data.mode === m && <span className="chip" style={{ marginLeft: 8, padding: "1px 8px", fontSize: 10.5 }}><span className="d" />{t("Active")}</span>}{data.pending?.mode === m && <span className="chip brass" style={{ marginLeft: 8, padding: "1px 8px", fontSize: 10.5 }}>{t("Pending")}</span>}</h4>
            <p>{t(AI_MODE_SUMMARY[m])}</p>
            {m !== "No-AI" && <div style={{ fontSize: 10.5, fontWeight: 700, marginTop: 8, color: data.endpoints[m].configured ? "var(--g-ok)" : "var(--muted-2)" }}>{data.endpoints[m].configured ? t("✓ endpoint configured") : t("endpoint not configured")}</div>}
          </div>
        ))}
      </div>

      <div className="card" style={{ marginBottom: 22 }}>
        <div className="cardhead">
          <h3>{t("What “{mode}” means", { mode: t(MODE_LABEL[sel]) })}</h3>
          <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
            <span className={`chip ${sel === "No-AI" ? "" : "brass"}`}>{sel === "No-AI" ? t("AI off") : t("AI on")}</span>
            {data.canEdit && sel !== data.mode && data.pending?.mode !== sel && (
              <button className="btn" disabled={busy} onClick={() => save({ mode: sel }, t("Deployment mode changed to {mode}.", { mode: t(MODE_LABEL[sel]) }))}>
                {data.deployed ? t("Request change (HR Head approval)") : t("Switch to {mode}", { mode: t(MODE_LABEL[sel]) })}
              </button>
            )}
          </div>
        </div>
        <div className="modedetail">
          <span className="k">{t("Data boundary")}</span><span>{t(md.boundary)}</span>
          <span className="k">{t("Retention")}</span><span>{sel === "Standard" ? (data.zdr ? t("Zero data retention agreed with Anthropic; not used for model training") : t("Per Anthropic's commercial API terms (not used for model training). Zero data retention is not confirmed for this deployment — see governance doc 04.")) : t(md.retention)}</span>
          <span className="k">{t("Quality")}</span><span>{t(md.quality)}</span>
          <span className="k">{t("Latency")}</span><span>{t(md.latency)}</span>
          <span className="k">{t("Disabled / degraded")}</span>
          <span>
            {t(md.disabled)}
            {sel === "Air-gapped" && (
              <>
                <div style={{ marginTop: 6 }}><b>{t("Falls back to rules-based:")}</b> {impact.disabled.map((s) => label(s, t)).join(", ")}</div>
                <div style={{ marginTop: 3 }}><b>{t("Degraded (heavier human review):")}</b> {impact.degraded.map((s) => label(s, t)).join(", ")}</div>
              </>
            )}
            {sel === "No-AI" && <div style={{ marginTop: 6 }}><b>{t("Disabled:")}</b> {t("all {n} governed steps", { n: AI_STEPS.length })}</div>}
          </span>
          {sel !== "No-AI" && <><span className="k">{t("Endpoint")}</span><span>{ep.configured ? <>{t("Configured · model")} <code>{ep.model}</code></> : <span style={{ color: "var(--g-hi)", fontWeight: 600 }}>{t("Not configured — AI steps return a clear error until it is. Set {env}.", { env: t(ENV_HINT[sel]) })}</span>}</span></>}
          {data.deployed && data.canEdit && <><span className="k">{t("Approval")}</span><span style={{ color: "var(--muted)" }}>{t("The survey is deployed — changing the mode now requires HR Head approval.")}</span></>}
        </div>
      </div>

      <div className="card" style={{ marginBottom: 22 }}>
        <div className="cardhead"><h3>{t("AI step register")}</h3><span className={`chip ${noAI ? "" : "brass"}`}>{noAI ? t("No-AI · every step globally off") : t("human in the loop")}</span></div>
        <p style={{ color: "var(--muted)", fontSize: 12.5, margin: "-6px 0 14px" }}>{noAI
          ? t("AI is disabled globally. Every governed step runs its manual or rules-based path; per-step switches are hidden.")
          : t("Each governed AI step, where it is used, its confidence and its default action. Defaults pre-select the in-context control, which the user can still override; switch AI off for a single step to run its manual path.")}</p>
        <div className="card pad0" style={{ border: "1px solid var(--line)" }}>
          <table>
            <thead><tr><th>{t("AI step")}</th><th>{t("Used in")}</th><th>{t("Confidence")}</th><th>{t("Default action")}</th><th>{t("Status")}</th>{!noAI && <th style={{ textAlign: "right" }}>{t("AI")}</th>}</tr></thead>
            <tbody>
              {AI_STEPS.map((s) => {
                const m = AI_STEP_META[s];
                const st = data.steps[s];
                const eff = effectiveControl(data.mode, st, s);
                const rulesFallback = data.mode === "Air-gapped" && m.airgap === "rules";
                const off = noAI || st.off;
                return (
                  <tr key={s} style={{ opacity: off || rulesFallback ? 0.6 : 1 }}>
                    <td><div style={{ fontWeight: 600 }}>{t(m.label)}</div><div style={{ fontSize: 11, color: "var(--muted)" }}>{t("Manual path: {path}", { path: t(m.fallback) })}</div></td>
                    <td style={{ fontSize: 12 }}>{m.modules.map((x) => t(x)).join(", ")}</td>
                    <td><span className={`confdot ${m.conf}`}>{t(m.conf)}</span></td>
                    <td>{off
                      ? <span className="control3" style={{ marginLeft: 0 }}><span className="a">{t("Manual only")}</span></span>
                      : <select className="dfltsel" value={st.control} disabled={!data.canEdit || busy} onChange={(e) => save({ step: s, control: e.target.value })}>
                          {CONTROLS.map((k) => <option key={k} value={k}>{t(CONTROL_LABEL[k])}{k === m.dflt ? " " + t("(default)") : ""}</option>)}
                        </select>}
                    </td>
                    <td style={{ fontSize: 11.5, color: "var(--muted)", whiteSpace: "nowrap" }}>
                      {noAI ? t("globally off") : st.off ? t("AI off") : rulesFallback ? t("rules-based (Air-gapped)") : eff === "Manual" ? t("Manual only") : t("AI on")}
                    </td>
                    {!noAI && (
                      <td style={{ textAlign: "right" }}>
                        <div
                          className={`sw ${st.off ? "" : "on"}${data.canEdit ? "" : " lock"}`}
                          style={{ width: 36, height: 20, display: "inline-block" }}
                          title={st.off ? t("AI off — click to switch on") : t("Switch AI off for this step")}
                          onClick={() => data.canEdit && !busy && save({ step: s, off: !st.off })}
                        />
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div style={{ fontSize: 11.5, color: "var(--muted-2)", marginTop: 8 }}>{t("High-confidence steps default to “Accept suggested”; Medium-confidence steps (focus-group note extraction and synthesis, non-training classification, learning-path generation, report narrative) default to “Always modify” so a human reviews them. A step set to “Manual only”, switched off, or in No-AI mode never calls a model. No AI feature outside this register ships.")}</div>
      </div>

      <IncidentLog incidents={data.incidents} canResolve={data.canResolve} />

      <div className="card">
        <div className="cardhead"><h3>{t("Audit trail")}</h3><span className="chip">{t("every change logged")}</span></div>
        <p style={{ color: "var(--muted)", fontSize: 12.5, margin: "-6px 0 12px" }}>{t("Every accept, modify or manual action and every mode or step-setting change (from → to) is recorded with who and when. Also visible in the Activity Log under “AI”.")}</p>
        <div className="card pad0" style={{ border: "1px solid var(--line)" }}>
          <table><thead><tr><th>{t("AI step")}</th><th>{t("Action")}</th><th>{t("Detail")}</th><th>{t("By")}</th><th>{t("When")}</th></tr></thead>
            <tbody>
              {data.audit.length === 0 ? <tr><td colSpan={5} style={{ color: "var(--muted)", padding: 16 }}>{t("No AI actions logged yet.")}</td></tr> :
                data.audit.map((a) => (
                  <tr key={a.id} className="auditrow">
                    <td style={{ fontWeight: 600 }}>{(AI_STEPS as readonly string[]).includes(a.step) ? label(a.step as AiStep, t) : a.step === "Configuration" ? t("Configuration") : a.step}</td>
                    <td>{a.action === "Config" ? <span className="aud-act Manual">{t("Config")}</span> : <span className={`aud-act ${a.action}`}>{AUDIT_ACTION[a.action] ? t(AUDIT_ACTION[a.action]) : a.action}</span>}</td>
                    <td style={{ color: "var(--muted)" }}>{a.detail}</td>
                    <td>{a.by}</td>
                    <td style={{ color: "var(--muted)" }}>{a.when}</td>
                  </tr>
                ))}
            </tbody></table>
        </div>
      </div>
    </>
  );
}

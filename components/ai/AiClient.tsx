"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  AI_MODES, AI_STEPS, AI_STEP_META, AI_MODE_DETAIL, AI_MODE_SUMMARY, CONTROL_LABEL, effectiveControl, modeImpact,
  type AiControl, type AiMode, type AiStep, type AiStepSetting,
} from "@/lib/ai/steps";

export interface AiData {
  canEdit: boolean; // Programme Admin
  canApprove: boolean; // HR Head — approves a mode change after survey deploy
  mode: AiMode;
  pending: { mode: AiMode; by: string } | null;
  deployed: boolean; // survey deployed → mode change needs HR Head approval
  steps: Record<AiStep, AiStepSetting>;
  endpoints: Record<AiMode, { configured: boolean; model: string | null }>;
  audit: { id: string; step: string; action: string; detail: string; by: string; when: string }[];
}

const ENV_HINT: Record<AiMode, string> = {
  "Standard": "ANTHROPIC_API_KEY",
  "Private AI": "PRIVATE_AI_BASE_URL (Bedrock / Vertex gateway in your tenancy) · optional PRIVATE_AI_API_KEY, PRIVATE_AI_MODEL",
  "Air-gapped": "AIRGAP_BASE_URL (self-hosted, Anthropic-compatible Messages endpoint) · optional AIRGAP_API_KEY, AIRGAP_MODEL",
  "No-AI": "—",
};
const CONTROLS = Object.keys(CONTROL_LABEL) as AiControl[];
const label = (s: AiStep) => AI_STEP_META[s].label;

export function AiClient({ data }: { data: AiData }) {
  const router = useRouter();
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
    if (!res.ok) { setErr(d.error || `Couldn't save (HTTP ${res.status}).`); return; }
    if (d.pending) setNote("Sent to the HR Head for approval — the survey is already deployed, so the current mode stays in force until approved.");
    else if (okNote) setNote(okNote);
    router.refresh();
  }

  return (
    <>
      <div className="ph"><div><h1>AI &amp; deployment</h1><p>Where the model runs, how each governed AI step behaves, and the audit trail. Every AI output is a draft a human acts on; No-AI mode turns everything manual.</p></div></div>
      {err && <div className="login-error" style={{ marginBottom: 12 }}>{err}</div>}
      {note && <div className="anchornote" style={{ marginBottom: 12 }}><div>{note}</div></div>}
      {!data.canEdit && <div className="anchornote" style={{ marginBottom: 14 }}><div>View only — only the Programme Admin changes the deployment mode and per-step settings.{data.canApprove ? " As HR Head you approve a mode change requested after the survey is deployed." : ""}</div></div>}

      {data.pending && (
        <div className="anchornote" style={{ marginBottom: 14, background: "var(--brass-050)", borderColor: "var(--brass-200)", color: "var(--brass-700)" }}>
          <div style={{ flex: 1 }}>
            <b>Mode change awaiting HR Head approval:</b> {data.mode} → {data.pending.mode} (requested by {data.pending.by}). The survey is deployed, so {data.mode} stays in force until the HR Head decides.
          </div>
          {data.canApprove && (
            <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
              <input placeholder="Reason (optional)" value={reason} onChange={(e) => setReason(e.target.value)} style={{ fontFamily: "inherit", fontSize: 12, padding: "6px 9px", border: "1px solid var(--line)", borderRadius: 7, width: 170 }} />
              <button className="btn" disabled={busy} onClick={() => save({ decision: "approve", reason: reason || undefined }, `Approved — deployment mode is now ${data.pending!.mode}.`)}>Approve</button>
              <button className="btn ghost" disabled={busy} onClick={() => save({ decision: "reject", reason: reason || undefined }, "Rejected — the mode is unchanged.")}>Reject</button>
            </div>
          )}
          {data.canEdit && <button className="btn ghost" disabled={busy} onClick={() => save({ cancelPending: true }, "Request withdrawn.")}>Withdraw request</button>}
        </div>
      )}

      <h3 style={{ margin: "0 0 12px" }}>Deployment mode</h3>
      <div className="grid" data-cols style={{ gridTemplateColumns: "repeat(4,1fr)", marginBottom: 16 }}>
        {AI_MODES.map((m) => (
          <div key={m} className={`modecard ${sel === m ? "on" : ""}`} style={{ borderStyle: data.pending?.mode === m ? "dashed" : undefined }} onClick={() => setSel(m)}>
            <h4>{m}{data.mode === m && <span className="chip" style={{ marginLeft: 8, padding: "1px 8px", fontSize: 10.5 }}><span className="d" />Active</span>}{data.pending?.mode === m && <span className="chip brass" style={{ marginLeft: 8, padding: "1px 8px", fontSize: 10.5 }}>Pending</span>}</h4>
            <p>{AI_MODE_SUMMARY[m]}</p>
            {m !== "No-AI" && <div style={{ fontSize: 10.5, fontWeight: 700, marginTop: 8, color: data.endpoints[m].configured ? "var(--g-ok)" : "var(--muted-2)" }}>{data.endpoints[m].configured ? "✓ endpoint configured" : "endpoint not configured"}</div>}
          </div>
        ))}
      </div>

      <div className="card" style={{ marginBottom: 22 }}>
        <div className="cardhead">
          <h3>What &ldquo;{sel}&rdquo; means</h3>
          <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
            <span className={`chip ${sel === "No-AI" ? "" : "brass"}`}>{sel === "No-AI" ? "AI off" : "AI on"}</span>
            {data.canEdit && sel !== data.mode && data.pending?.mode !== sel && (
              <button className="btn" disabled={busy} onClick={() => save({ mode: sel }, `Deployment mode changed to ${sel}.`)}>
                {data.deployed ? "Request change (HR Head approval)" : `Switch to ${sel}`}
              </button>
            )}
          </div>
        </div>
        <div className="modedetail">
          <span className="k">Data boundary</span><span>{md.boundary}</span>
          <span className="k">Retention</span><span>{md.retention}</span>
          <span className="k">Quality</span><span>{md.quality}</span>
          <span className="k">Latency</span><span>{md.latency}</span>
          <span className="k">Disabled / degraded</span>
          <span>
            {md.disabled}
            {sel === "Air-gapped" && (
              <>
                <div style={{ marginTop: 6 }}><b>Falls back to rules-based:</b> {impact.disabled.map(label).join(", ")}</div>
                <div style={{ marginTop: 3 }}><b>Degraded (heavier human review):</b> {impact.degraded.map(label).join(", ")}</div>
              </>
            )}
            {sel === "No-AI" && <div style={{ marginTop: 6 }}><b>Disabled:</b> all {AI_STEPS.length} governed steps</div>}
          </span>
          {sel !== "No-AI" && <><span className="k">Endpoint</span><span>{ep.configured ? <>Configured · model <code>{ep.model}</code></> : <span style={{ color: "var(--g-hi)", fontWeight: 600 }}>Not configured — AI steps return a clear error until it is. Set {ENV_HINT[sel]}.</span>}</span></>}
          {data.deployed && data.canEdit && <><span className="k">Approval</span><span style={{ color: "var(--muted)" }}>The survey is deployed — changing the mode now requires HR Head approval.</span></>}
        </div>
      </div>

      <div className="card" style={{ marginBottom: 22 }}>
        <div className="cardhead"><h3>AI step register</h3><span className={`chip ${noAI ? "" : "brass"}`}>{noAI ? "No-AI · every step globally off" : "human in the loop"}</span></div>
        <p style={{ color: "var(--muted)", fontSize: 12.5, margin: "-6px 0 14px" }}>{noAI
          ? "AI is disabled globally. Every governed step runs its manual or rules-based path; per-step switches are hidden."
          : "Each governed AI step, where it is used, its confidence and its default action. Defaults pre-select the in-context control, which the user can still override; switch AI off for a single step to run its manual path."}</p>
        <div className="card pad0" style={{ border: "1px solid var(--line)" }}>
          <table>
            <thead><tr><th>AI step</th><th>Used in</th><th>Confidence</th><th>Default action</th><th>Status</th>{!noAI && <th style={{ textAlign: "right" }}>AI</th>}</tr></thead>
            <tbody>
              {AI_STEPS.map((s) => {
                const m = AI_STEP_META[s];
                const st = data.steps[s];
                const eff = effectiveControl(data.mode, st, s);
                const rulesFallback = data.mode === "Air-gapped" && m.airgap === "rules";
                const off = noAI || st.off;
                return (
                  <tr key={s} style={{ opacity: off || rulesFallback ? 0.6 : 1 }}>
                    <td><div style={{ fontWeight: 600 }}>{m.label}</div><div style={{ fontSize: 11, color: "var(--muted)" }}>Manual path: {m.fallback}</div></td>
                    <td style={{ fontSize: 12 }}>{m.modules.join(", ")}</td>
                    <td><span className={`confdot ${m.conf}`}>{m.conf}</span></td>
                    <td>{off
                      ? <span className="control3" style={{ marginLeft: 0 }}><span className="a">Manual only</span></span>
                      : <select className="dfltsel" value={st.control} disabled={!data.canEdit || busy} onChange={(e) => save({ step: s, control: e.target.value })}>
                          {CONTROLS.map((k) => <option key={k} value={k}>{CONTROL_LABEL[k]}{k === m.dflt ? " (default)" : ""}</option>)}
                        </select>}
                    </td>
                    <td style={{ fontSize: 11.5, color: "var(--muted)", whiteSpace: "nowrap" }}>
                      {noAI ? "globally off" : st.off ? "AI off" : rulesFallback ? "rules-based (Air-gapped)" : eff === "Manual" ? "Manual only" : "AI on"}
                    </td>
                    {!noAI && (
                      <td style={{ textAlign: "right" }}>
                        <div
                          className={`sw ${st.off ? "" : "on"}${data.canEdit ? "" : " lock"}`}
                          style={{ width: 36, height: 20, display: "inline-block" }}
                          title={st.off ? "AI off — click to switch on" : "Switch AI off for this step"}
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
        <div style={{ fontSize: 11.5, color: "var(--muted-2)", marginTop: 8 }}>High-confidence steps default to &ldquo;Accept suggested&rdquo;; Medium-confidence steps (focus-group note extraction and synthesis, non-training classification, learning-path generation, report narrative) default to &ldquo;Always modify&rdquo; so a human reviews them. A step set to &ldquo;Manual only&rdquo;, switched off, or in No-AI mode never calls a model. No AI feature outside this register ships.</div>
      </div>

      <div className="card">
        <div className="cardhead"><h3>Audit trail</h3><span className="chip">every change logged</span></div>
        <p style={{ color: "var(--muted)", fontSize: 12.5, margin: "-6px 0 12px" }}>Every accept, modify or manual action and every mode or step-setting change (from → to) is recorded with who and when. Also visible in the Activity Log under &ldquo;AI&rdquo;.</p>
        <div className="card pad0" style={{ border: "1px solid var(--line)" }}>
          <table><thead><tr><th>AI step</th><th>Action</th><th>Detail</th><th>By</th><th>When</th></tr></thead>
            <tbody>
              {data.audit.length === 0 ? <tr><td colSpan={5} style={{ color: "var(--muted)", padding: 16 }}>No AI actions logged yet.</td></tr> :
                data.audit.map((a) => (
                  <tr key={a.id} className="auditrow">
                    <td style={{ fontWeight: 600 }}>{(AI_STEPS as readonly string[]).includes(a.step) ? label(a.step as AiStep) : a.step}</td>
                    <td>{a.action === "Config" ? <span className="aud-act Manual">Config</span> : <span className={`aud-act ${a.action}`}>{a.action}</span>}</td>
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

"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  AI_MODES, AI_STEPS, AI_STEP_META, AI_MODE_DETAIL, AI_MODE_SUMMARY, effectiveControl,
  type AiControl, type AiMode, type AiStep, type AiStepSetting,
} from "@/lib/ai/steps";

export interface AiData {
  canEdit: boolean;
  mode: AiMode;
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
const CONTROL_LABEL: Record<AiControl, string> = { Accept: "Accept suggested", Modify: "Always modify", Manual: "Manual only" };

export function AiClient({ data }: { data: AiData }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const noAI = data.mode === "No-AI";
  const md = AI_MODE_DETAIL[data.mode];
  const ep = data.endpoints[data.mode];

  async function save(body: Record<string, unknown>) {
    if (!data.canEdit) return;
    setBusy(true); setErr(null);
    const res = await fetch("/api/ai", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const d = await res.json().catch(() => ({} as { error?: string }));
    setBusy(false);
    if (!res.ok) { setErr(d.error || `Couldn't save (HTTP ${res.status}).`); return; }
    router.refresh();
  }

  return (
    <>
      <div className="ph"><div><h1>AI &amp; deployment</h1><p>Where the model runs, how each AI step is governed, and the audit trail. Every AI output is a draft a human acts on; No-AI mode turns everything manual.</p></div></div>
      {err && <div className="login-error" style={{ marginBottom: 12 }}>{err}</div>}
      {!data.canEdit && <div className="anchornote" style={{ marginBottom: 14 }}><div>View only — the Programme Admin sets the deployment mode and per-step controls.</div></div>}

      <h3 style={{ margin: "0 0 12px" }}>Deployment mode</h3>
      <div className="grid" data-cols style={{ gridTemplateColumns: "repeat(4,1fr)", marginBottom: 16 }}>
        {AI_MODES.map((m) => (
          <div key={m} className={`modecard ${data.mode === m ? "on" : ""}`} style={{ cursor: data.canEdit && !busy ? "pointer" : "default", opacity: busy ? 0.7 : 1 }} onClick={() => data.mode !== m && save({ mode: m })}>
            <h4>{m}</h4><p>{AI_MODE_SUMMARY[m]}</p>
            {m !== "No-AI" && <div style={{ fontSize: 10.5, fontWeight: 700, marginTop: 8, color: data.endpoints[m].configured ? "var(--g-ok)" : "var(--muted-2)" }}>{data.endpoints[m].configured ? "✓ endpoint configured" : "endpoint not configured"}</div>}
          </div>
        ))}
      </div>

      <div className="card" style={{ marginBottom: 22 }}>
        <div className="cardhead"><h3>What &ldquo;{data.mode}&rdquo; means</h3><span className={`chip ${noAI ? "" : "brass"}`}>{noAI ? "AI off" : "AI on"}</span></div>
        <div className="modedetail">
          <span className="k">Data boundary</span><span>{md.boundary}</span>
          <span className="k">Retention</span><span>{md.retention}</span>
          <span className="k">Quality</span><span>{md.quality}</span>
          <span className="k">Latency</span><span>{md.latency}</span>
          <span className="k">What&apos;s disabled</span><span>{md.disabled}</span>
          {!noAI && <><span className="k">Endpoint</span><span>{ep.configured ? <>Configured · model <code>{ep.model}</code></> : <span style={{ color: "var(--g-hi)", fontWeight: 600 }}>Not configured — AI steps return a clear error until it is. Set {ENV_HINT[data.mode]}.</span>}</span></>}
          {!noAI && <><span className="k">Configuration</span><span style={{ color: "var(--muted)" }}>{ENV_HINT[data.mode]}</span></>}
        </div>
      </div>

      <div className="card" style={{ marginBottom: 22 }}>
        <div className="cardhead"><h3>Per-step AI control</h3><span className={`chip ${noAI ? "" : "brass"}`}>{noAI ? "No-AI · all manual" : "human in the loop"}</span></div>
        <p style={{ color: "var(--muted)", fontSize: 12.5, margin: "-6px 0 14px" }}>{noAI ? "AI is disabled globally. Every step runs its manual or rules-based path." : "Set the default action per step, or switch AI off for a single step. Defaults apply automatically but are always overridable in-context."}</p>
        {AI_STEPS.map((s) => {
          const meta = AI_STEP_META[s];
          const st = data.steps[s];
          const off = noAI || st.off;
          const eff = effectiveControl(data.mode, st, s);
          return (
            <div key={s} className={`aistep2 ${off ? "off" : ""}`}>
              <div><div className="nm">{s}</div><div className="sub">Used in {meta.used} · <span className={`confdot ${meta.conf}`}>{meta.conf} confidence</span></div></div>
              <div>{off
                ? <span className="control3"><span className="a">Manual</span></span>
                : <select className="dfltsel" value={CONTROL_LABEL[st.control]} disabled={!data.canEdit || busy} onChange={(e) => save({ step: s, control: (Object.keys(CONTROL_LABEL) as AiControl[]).find((k) => CONTROL_LABEL[k] === e.target.value) })}>
                    {(Object.keys(CONTROL_LABEL) as AiControl[]).map((k) => <option key={k}>{CONTROL_LABEL[k]}</option>)}
                  </select>}
              </div>
              <div style={{ fontSize: 11, color: "var(--muted)", textAlign: "right" }}>{off ? (noAI ? "globally off" : "AI off") : eff === "Manual" ? "manual only" : "AI on"}</div>
              <div>{!noAI && <div className={`sw ${st.off ? "" : "on"}${data.canEdit ? "" : " lock"}`} style={{ width: 36, height: 20 }} onClick={() => !busy && save({ step: s, off: !st.off })} />}</div>
            </div>
          );
        })}
        <div style={{ fontSize: 11.5, color: "var(--muted-2)", marginTop: 8 }}>Confidence reflects how reliable the AI is on that task; lower-confidence steps default to &ldquo;Always modify&rdquo; so a human reviews them. A step set to Manual (or No-AI mode) never calls a model.</div>
      </div>

      <div className="card">
        <div className="cardhead"><h3>Audit trail</h3><span className="chip">every override logged</span></div>
        <p style={{ color: "var(--muted)", fontSize: 12.5, margin: "-6px 0 12px" }}>Every accept, modify or manual action is recorded with who and when — required for governance and defensibility. Also visible in the Activity Log under &ldquo;AI&rdquo;.</p>
        <div className="card pad0" style={{ border: "1px solid var(--line)" }}>
          <table><thead><tr><th>AI step</th><th>Action</th><th>Detail</th><th>By</th><th>When</th></tr></thead>
            <tbody>
              {data.audit.length === 0 ? <tr><td colSpan={5} style={{ color: "var(--muted)", padding: 16 }}>No AI actions logged yet.</td></tr> :
                data.audit.map((a) => (
                  <tr key={a.id} className="auditrow">
                    <td style={{ fontWeight: 600 }}>{a.step}</td>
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

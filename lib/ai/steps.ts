// AI governance vocabulary (BRD §10.4, v2.1) — shared by server and client code.
// Every AI step in the engine is a draft a human acts on; where the model runs is a client choice.
// No AI feature outside AI_STEPS may ship (§10.4 "Governed AI steps").

export const AI_MODES = ["Standard", "Private AI", "Air-gapped", "No-AI"] as const;
export type AiMode = (typeof AI_MODES)[number];

// Step ids are stable strings persisted in Organisation.aiStepsJson and passed to assertAiStep().
// The six v2.0 ids are unchanged (existing callers keep working); v2.1 adds four more and splits
// focus-group note extraction from synthesis, and non-training classification from deduplication.
export const AI_STEPS = [
  "JD parsing",
  "Skill canonicalisation",
  "Focus-group note extraction",
  "Focus-group synthesis",
  "Non-training classification",
  "Deduplication",
  "Learning-path generation",
  "Report narrative",
  "Setup field suggestions",
  "Service recommendations",
] as const;
export type AiStep = (typeof AI_STEPS)[number];

/** Accept = the AI suggestion applies by default · Modify = always reviewed/edited by a human ·
 *  Manual = AI is not called; the step runs its manual / rules-based path. */
export const AI_CONTROLS = ["Accept", "Modify", "Manual"] as const;
export type AiControl = (typeof AI_CONTROLS)[number];

/** Exact control labels (BRD §10.4). */
export const CONTROL_LABEL: Record<AiControl, string> = { Accept: "Accept suggested", Modify: "Always modify", Manual: "Manual only" };

export interface AiStepSetting {
  control: AiControl;
  off: boolean; // AI switched off for this single step ("AI off")
}

export type AiConfidence = "High" | "Medium";

export interface AiStepMeta {
  label: string; // display name on the AI & Deployment register
  modules: string[]; // modules the step is used in
  used: string; // modules joined, kept for older callers
  conf: AiConfidence;
  dflt: AiControl; // High → Accept, Medium → Modify ("Always modify")
  /** Air-gapped behaviour: falls back to its rules-based path, or still runs on the self-hosted model with heavier review. */
  airgap: "rules" | "degraded";
  fallback: string; // what the manual / rules-based path does
}

const meta = (label: string, modules: string[], conf: AiConfidence, airgap: AiStepMeta["airgap"], fallback: string): AiStepMeta =>
  ({ label, modules, used: modules.join(" · "), conf, dflt: conf === "High" ? "Accept" : "Modify", airgap, fallback });

export const AI_STEP_META: Record<AiStep, AiStepMeta> = {
  "JD parsing": meta("JD parsing", ["Framework"], "High", "degraded", "Framework built from the structured JD / framework workbooks and by hand"),
  "Skill canonicalisation": meta("Skill canonicalisation / framework alignment", ["Framework", "Data Import"], "High", "rules", "Exact and normalised-name matching against the skills dictionary"),
  "Focus-group note extraction": meta("Focus-group note extraction", ["Focus Groups"], "Medium", "degraded", "Facilitator captures structured observations by hand"),
  "Focus-group synthesis": meta("Focus-group synthesis", ["Focus Groups"], "Medium", "degraded", "Facilitator groups observations into themes by hand"),
  "Non-training classification": meta("Non-training classification", ["TNI"], "Medium", "rules", "Root-cause rules route Tooling / Process / Staffing causes out of training"),
  "Deduplication": meta("Deduplication", ["TNI"], "High", "rules", "Rules-based merge of needs by canonical item and audience"),
  "Learning-path generation": meta("Learning-path generation", ["Learning Paths"], "Medium", "degraded", "Rules-based sequence: priority order, prerequisites first, capacity-paced"),
  "Report narrative": meta("Report narrative", ["TNA Report"], "Medium", "degraded", "Narrative written by hand over the computed figures"),
  "Setup field suggestions": meta("Setup field suggestions", ["Organisation Setup"], "High", "rules", "Industry-template defaults pre-fill the setup fields"),
  "Service recommendations": meta("Service recommendations", ["Edstellar Services"], "High", "rules", "Gap-to-catalogue mapping rules pick recommended offerings"),
};

export const AI_MODE_SUMMARY: Record<AiMode, string> = {
  "Standard": "External Claude API, PII stripped at the boundary",
  "Private AI": "Claude in the client cloud (Bedrock / Vertex)",
  "Air-gapped": "Self-hosted model, lower quality on fuzzy tasks",
  "No-AI": "AI disabled end to end; every step manual",
};

export const AI_MODE_DETAIL: Record<AiMode, { boundary: string; retention: string; quality: string; latency: string; disabled: string }> = {
  "Standard": { boundary: "Prompts leave to the Claude API with PII stripped at the boundary", retention: "Zero-retention; covered by DPA", quality: "Full quality on all tasks", latency: "Fastest", disabled: "Nothing disabled" },
  "Private AI": { boundary: "Claude runs inside the client cloud (AWS Bedrock / Google Vertex); data never leaves the tenancy", retention: "Governed by the client cloud; no external retention", quality: "Full quality, same model", latency: "Fast", disabled: "Nothing disabled" },
  "Air-gapped": { boundary: "Self-hosted open model on client infrastructure; no external calls", retention: "Fully on-premise", quality: "Lower on fuzzy tasks (synthesis, narrative); heavier human review", latency: "Depends on client hardware", disabled: "Some AI assists fall back to rules-based; fuzzy tasks are degraded" },
  "No-AI": { boundary: "No model is called at all", retention: "No AI data processed", quality: "Not applicable — all steps manual", latency: "n/a", disabled: "All AI steps run their manual / rules-based path" },
};

/** Which steps a mode disables (manual / rules-based) or degrades (runs with heavier review). */
export function modeImpact(mode: AiMode): { disabled: AiStep[]; degraded: AiStep[] } {
  if (mode === "No-AI") return { disabled: [...AI_STEPS], degraded: [] };
  if (mode === "Air-gapped") return {
    disabled: AI_STEPS.filter((s) => AI_STEP_META[s].airgap === "rules"),
    degraded: AI_STEPS.filter((s) => AI_STEP_META[s].airgap === "degraded"),
  };
  return { disabled: [], degraded: [] };
}

export function defaultStepSettings(): Record<AiStep, AiStepSetting> {
  return Object.fromEntries(AI_STEPS.map((s) => [s, { control: AI_STEP_META[s].dflt, off: false }])) as Record<AiStep, AiStepSetting>;
}

/** The control that actually applies: No-AI mode, a step switched off, or (Air-gapped) a step
 *  that falls back to rules-based forces Manual. */
export function effectiveControl(mode: AiMode, setting: AiStepSetting | undefined, step: AiStep): AiControl {
  if (mode === "No-AI") return "Manual";
  if (mode === "Air-gapped" && AI_STEP_META[step].airgap === "rules") return "Manual";
  const s = setting ?? { control: AI_STEP_META[step].dflt, off: false };
  return s.off ? "Manual" : s.control;
}

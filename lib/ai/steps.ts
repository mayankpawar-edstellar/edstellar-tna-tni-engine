// AI governance vocabulary (BRD §10.4, v2.0) — shared by server and client code.
// Every AI step in the engine is a draft a human acts on; where the model runs is a client choice.

export const AI_MODES = ["Standard", "Private AI", "Air-gapped", "No-AI"] as const;
export type AiMode = (typeof AI_MODES)[number];

export const AI_STEPS = [
  "JD parsing",
  "Skill canonicalisation",
  "Focus-group synthesis",
  "Deduplication",
  "Learning-path generation",
  "Report narrative",
] as const;
export type AiStep = (typeof AI_STEPS)[number];

/** Accept = the AI suggestion applies by default · Modify = always reviewed/edited by a human ·
 *  Manual = AI is not called; the step runs its manual / rules-based path. */
export const AI_CONTROLS = ["Accept", "Modify", "Manual"] as const;
export type AiControl = (typeof AI_CONTROLS)[number];

export interface AiStepSetting {
  control: AiControl;
  off: boolean; // AI switched off for this single step
}

export const AI_STEP_META: Record<AiStep, { used: string; conf: "High" | "Medium"; dflt: AiControl }> = {
  "JD parsing": { used: "Framework", conf: "High", dflt: "Accept" },
  "Skill canonicalisation": { used: "Framework · Data Import", conf: "High", dflt: "Accept" },
  "Focus-group synthesis": { used: "Focus Groups", conf: "Medium", dflt: "Modify" },
  "Deduplication": { used: "TNI", conf: "High", dflt: "Accept" },
  "Learning-path generation": { used: "Learning Paths", conf: "Medium", dflt: "Modify" },
  "Report narrative": { used: "TNA Report", conf: "Medium", dflt: "Modify" },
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
  "Air-gapped": { boundary: "Self-hosted open model on client infrastructure; no external calls", retention: "Fully on-premise", quality: "Lower on fuzzy tasks (synthesis, narrative); heavier human review", latency: "Depends on client hardware", disabled: "Some AI assists degrade to rules-based" },
  "No-AI": { boundary: "No model is called at all", retention: "No AI data processed", quality: "Not applicable — all steps manual", latency: "n/a", disabled: "All AI steps run their manual / rules-based path" },
};

export function defaultStepSettings(): Record<AiStep, AiStepSetting> {
  return Object.fromEntries(AI_STEPS.map((s) => [s, { control: AI_STEP_META[s].dflt, off: false }])) as Record<AiStep, AiStepSetting>;
}

/** The control that actually applies: No-AI mode or a step switched off forces Manual. */
export function effectiveControl(mode: AiMode, setting: AiStepSetting | undefined, step: AiStep): AiControl {
  if (mode === "No-AI") return "Manual";
  const s = setting ?? { control: AI_STEP_META[step].dflt, off: false };
  return s.off ? "Manual" : s.control;
}

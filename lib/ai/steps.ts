// AI governance vocabulary (BRD §10.4, v2.1) — shared by server and client code.
// Every AI step in the engine is a draft a human acts on; where the model runs is a client choice.
// No AI feature outside AI_STEPS may ship (§10.4 "Governed AI steps").
import { tx } from "@/lib/i18n/config";


export const AI_MODES = [tx("Standard"), tx("Private AI"), tx("Air-gapped"), tx("No-AI")] as const;
export type AiMode = (typeof AI_MODES)[number];

// Step ids are stable strings persisted in Organisation.aiStepsJson and passed to assertAiStep().
// The six v2.0 ids are unchanged (existing callers keep working); v2.1 adds four more and splits
// focus-group note extraction from synthesis, and non-training classification from deduplication.
export const AI_STEPS = [
  tx("JD parsing"),
  tx("Skill canonicalisation"),
  tx("Focus-group note extraction"),
  tx("Focus-group synthesis"),
  tx("Non-training classification"),
  tx("Deduplication"),
  tx("Learning-path generation"),
  tx("Report narrative"),
  tx("Setup field suggestions"),
  tx("Service recommendations"),
  tx("Library suggestions"),
] as const;
export type AiStep = (typeof AI_STEPS)[number];

/** Accept = the AI suggestion applies by default · Modify = always reviewed/edited by a human ·
 *  Manual = AI is not called; the step runs its manual / rules-based path. */
export const AI_CONTROLS = ["Accept", "Modify", "Manual"] as const;
export type AiControl = (typeof AI_CONTROLS)[number];

/** Exact control labels (BRD §10.4). */
export const CONTROL_LABEL: Record<AiControl, string> = { Accept: tx("Accept suggested"), Modify: tx("Always modify"), Manual: tx("Manual only") };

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
  "JD parsing": meta(tx("JD parsing"), [tx("Framework")], "High", "degraded", tx("Framework built from the structured JD / framework workbooks and by hand")),
  "Skill canonicalisation": meta(tx("Skill canonicalisation / framework alignment"), [tx("Framework"), tx("Data Import")], "High", "rules", tx("Exact and normalised-name matching against the skills dictionary")),
  "Focus-group note extraction": meta(tx("Focus-group note extraction"), [tx("Focus Groups")], "Medium", "degraded", tx("Facilitator captures structured observations by hand")),
  "Focus-group synthesis": meta(tx("Focus-group synthesis"), [tx("Focus Groups")], "Medium", "degraded", tx("Facilitator groups observations into themes by hand")),
  "Non-training classification": meta(tx("Non-training classification"), [tx("TNI")], "Medium", "rules", tx("Root-cause rules route Tooling / Process / Staffing causes out of training")),
  "Deduplication": meta(tx("Deduplication"), [tx("TNI")], "High", "rules", tx("Rules-based merge of needs by canonical item and audience")),
  "Learning-path generation": meta(tx("Learning-path generation"), [tx("Learning Paths")], "Medium", "degraded", tx("Rules-based sequence: priority order, prerequisites first, capacity-paced")),
  "Report narrative": meta(tx("Report narrative"), [tx("TNA Report")], "Medium", "degraded", tx("Narrative written by hand over the computed figures")),
  "Setup field suggestions": meta(tx("Setup field suggestions"), [tx("Organisation Setup")], "High", "rules", tx("Industry-template defaults pre-fill the setup fields")),
  "Service recommendations": meta(tx("Service recommendations"), [tx("Edstellar Services")], "High", "rules", tx("Gap-to-catalogue mapping rules pick recommended offerings")),
  "Library suggestions": meta(tx("Library suggestions"), [tx("Framework")], "Medium", "rules", tx("Industry-pack items not yet in the framework, mapped to roles by role type at the library's suggested level")),
};

export const AI_MODE_SUMMARY: Record<AiMode, string> = {
  "Standard": tx("External Claude API, PII stripped at the boundary"),
  "Private AI": tx("Claude in the client cloud (Bedrock / Vertex)"),
  "Air-gapped": tx("Self-hosted model, lower quality on fuzzy tasks"),
  "No-AI": tx("AI disabled end to end; every step manual"),
};

export const AI_MODE_DETAIL: Record<AiMode, { boundary: string; retention: string; quality: string; latency: string; disabled: string }> = {
  "Standard": { boundary: tx("Prompts leave to the Claude API with PII stripped at the boundary"), retention: tx("Per the provider's commercial API terms; zero data retention only where agreed with Anthropic"), quality: tx("Full quality on all tasks"), latency: tx("Fastest"), disabled: tx("Nothing disabled") },
  "Private AI": { boundary: tx("Claude runs inside the client cloud (AWS Bedrock / Google Vertex); data never leaves the tenancy"), retention: tx("Governed by the client cloud; no external retention"), quality: tx("Full quality, same model"), latency: tx("Fast"), disabled: tx("Nothing disabled") },
  "Air-gapped": { boundary: tx("Self-hosted open model on client infrastructure; no external calls"), retention: tx("Fully on-premise"), quality: tx("Lower on fuzzy tasks (synthesis, narrative); heavier human review"), latency: tx("Depends on client hardware"), disabled: tx("Some AI assists fall back to rules-based; fuzzy tasks are degraded") },
  "No-AI": { boundary: tx("No model is called at all"), retention: tx("No AI data processed"), quality: tx("Not applicable — all steps manual"), latency: "n/a", disabled: tx("All AI steps run their manual / rules-based path") },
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

/** AI incident log vocabulary (governance doc 07) — client-safe. */
export const INCIDENT_SEVERITIES = [tx("Low"), tx("Medium"), tx("High"), tx("Critical")] as const;
export const INCIDENT_TYPES = [tx("Inaccurate output"), tx("Personal data exposure"), tx("Bias or unfair output"), tx("Unavailable / failed"), tx("Misuse"), tx("Other")] as const;

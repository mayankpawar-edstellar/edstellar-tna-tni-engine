// AI focus-group synthesis (BRD §6.6): cluster raw session notes into themes, tag each to a
// canonical framework item, and propose a root cause + triangulation direction. Every theme is
// facilitator-confirmed before it enters triangulation (human-confirmation gate).
import "server-only";
import { completeJson } from "@/lib/ai/provider";
import { ROOT_CAUSES as RC, normRootCause } from "@/lib/fgd/rules";

export interface SynthTheme {
  name: string;
  linkedItemName: string; // a canonical skill/competency name, or "net-new"
  isNetNew: boolean;
  direction: "Strength" | "Gap" | "Emerging need";
  severity: "High" | "Medium" | "Low";
  rootCause: string; // Skill or knowledge | Tooling | Process | Staffing or capacity | Leadership or culture | External
  observations: string[]; // supporting quotes, no personal identifiers
  affected: string | null;
  surveyFinding: string | null;
  focusGroupFinding: string | null; // what the groups actually said, in one line
  surveyRelation: "Corroborates" | "Contradicts" | "Extends" | null;
}

const ROOT_CAUSES: string[] = [...RC];

export interface ExtractedObservation {
  linkedItemName: string; direction: "Gap" | "Strength" | "Emerging need"; rootCause: string; severity: "High" | "Medium" | "Low"; note: string;
}

/** AI-extract discrete structured observations from raw facilitator notes (BRD §6.6). */
export async function extractObservations(notes: string, canonicalItems: string[]): Promise<ExtractedObservation[]> {
  const prompt = `You are a facilitator turning raw focus-group notes into discrete, structured observations — one per distinct point raised.

For each observation give:
- linkedItemName: the closest canonical skill/competency (choose from the list), or "net-new" if not listed.
- direction: "Gap", "Strength", or "Emerging need".
- rootCause: EXACTLY one of ${ROOT_CAUSES.map((c) => `"${c}"`).join(", ")}. Use "Process"/"Tooling" when the cause is clearly not a skill gap.
- severity: "High" | "Medium" | "Low".
- note: a short evidence statement, NO personal identifiers.

CANONICAL ITEMS: ${canonicalItems.join(" | ")}

Return JSON: { "observations": [ {"linkedItemName","direction","rootCause","severity","note"} ] }

RAW NOTES:
"""
${notes.slice(0, 20000)}
"""`;
  const res = await completeJson<{ observations: ExtractedObservation[] }>(prompt, { effort: "medium", maxTokens: 6000, step: "Focus-group note extraction" });
  return (res.observations || []).map((o) => ({
    linkedItemName: o.linkedItemName || "net-new",
    direction: (["Gap", "Strength", "Emerging need"] as const).includes(o.direction) ? o.direction : "Gap",
    rootCause: normRootCause(o.rootCause),
    severity: (["High", "Medium", "Low"] as const).includes(o.severity) ? o.severity : "Medium",
    note: o.note || "",
  }));
}

export async function synthesiseThemes(notes: string, canonicalItems: string[], surveyFindings: string[]): Promise<SynthTheme[]> {
  const prompt = `You are an L&D facilitator synthesising focus-group notes for a Training Needs Analysis.

Cluster the raw notes below into distinct THEMES. For each theme:
- name: a short, specific theme title.
- linkedItemName: the single closest canonical skill/competency it concerns (choose EXACTLY from the list below), or "net-new" if it is a real need not in the list.
- direction: "Strength", "Gap", or "Emerging need".
- severity: "High", "Medium", or "Low".
- rootCause: EXACTLY one of ${ROOT_CAUSES.map((c) => `"${c}"`).join(", ")}. Choose "Process" or "Tooling" when the notes indicate the cause is NOT a skill gap.
- observations: 1-3 short supporting statements, with NO personal identifiers.
- affected: affected roles/departments/levels, or null.
- surveyFinding: the closest survey finding it tests (choose from the list below), or null.
- focusGroupFinding: one line summarising what the groups actually said about it (no personal identifiers).
- surveyRelation: judged against that finding — "Corroborates" (supports the gap), "Contradicts" (the cause is process/tooling, not skill), or "Extends" (a net-new need the survey never measured). null if unclear.

CANONICAL ITEMS: ${canonicalItems.join(" | ")}
SURVEY FINDINGS (gaps to probe): ${surveyFindings.length ? surveyFindings.join(" | ") : "(none provided)"}

Return JSON: { "themes": [ { "name","linkedItemName","direction","severity","rootCause","observations":[...],"affected","surveyFinding","focusGroupFinding","surveyRelation" } ] }

RAW FOCUS-GROUP NOTES:
"""
${notes.slice(0, 30000)}
"""`;

  const res = await completeJson<{ themes: SynthTheme[] }>(prompt, { effort: "high", maxTokens: 10000, step: "Focus-group synthesis" });
  return (res.themes || []).map((t) => ({
    name: t.name,
    linkedItemName: t.linkedItemName || "net-new",
    isNetNew: (t.linkedItemName || "").toLowerCase() === "net-new",
    direction: coerce(t.direction, ["Strength", "Gap", "Emerging need"], "Gap"),
    severity: coerce(t.severity, ["High", "Medium", "Low"], "Medium"),
    rootCause: normRootCause(t.rootCause),
    observations: Array.isArray(t.observations) ? t.observations.slice(0, 4) : [],
    affected: t.affected || null,
    surveyFinding: t.surveyFinding || null,
    focusGroupFinding: t.focusGroupFinding || null,
    surveyRelation: t.surveyRelation && ["Corroborates", "Contradicts", "Extends"].includes(t.surveyRelation) ? t.surveyRelation : null,
  }));
}

function coerce<T extends string>(v: string, allowed: T[], d: T): T {
  return (allowed as string[]).includes(v) ? (v as T) : d;
}

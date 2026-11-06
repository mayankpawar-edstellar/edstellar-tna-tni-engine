// AI narrative for the TNA Report (BRD §8.1, §8.3): the executive overview, findings,
// recommendations, conclusion and 30-60-90 plan drafted from the computed findings. Editable per
// block in Draft (Save / Cancel); a human approves before lock. Blocks the AI does not draft are
// filled from deterministic defaults (lib/analysis/report.ts) so the report works in Manual mode too.
import "server-only";
import { completeJson } from "@/lib/ai/provider";

/** Strategic context captured at setup (BRD v2.0 §7.1) — frames the narrative only. */
export interface StrategicContext {
  vision?: string | null;
  goals?: string | null;
  priorities?: string | null;
  standards?: string[];
}

export interface Plan306090 { d30: string; d60: string; d90: string }

/** Stored in TnaReport.narrativeJson. Every block is optional on disk; defaults fill the gaps. */
export interface TnaNarrative {
  /** Executive Overview summary narrative. */
  executiveOverview: string;
  /** Up to five numbered top findings / recommendations. */
  topFindings: string[];
  topRecommendations: string[];
  /** Business and Strategic Context framing paragraph. */
  context?: string;
  /** Next Steps / Conclusion narrative. */
  conclusion?: string;
  /** Assumptions and Risks (pre-populated, editable). */
  assumptions?: string[];
  /** Roadmap and 30-60-90 action plan. */
  plan30_60_90?: Plan306090;
  /** "In one line" summary per section id. */
  oneLiners?: Record<string, string>;
}

/** Compact, already-computed findings handed to the model (no personal identifiers). */
export interface NarrativeInput {
  avgGap: number; c1Gaps: number; itemsWithGap: number; assessed: number; perceptionPct: number;
  topNeeds: string[]; domainGap: string[]; triangulation: string[]; nonTraining: string[]; netNew: string[];
}

export async function generateTnaNarrative(orgName: string, data: NarrativeInput, strategy?: StrategicContext): Promise<Partial<TnaNarrative>> {
  const ctx = [
    strategy?.vision && `Vision: ${strategy.vision}`,
    strategy?.goals && `Strategic goals: ${strategy.goals}`,
    strategy?.priorities && `Transformation priorities: ${strategy.priorities}`,
    strategy?.standards?.length && `Regulatory / standards: ${strategy.standards.join(", ")}`,
  ].filter(Boolean).join("\n");
  const prompt = `You are a training-needs consultant writing a TNA report for "${orgName}". Be precise, sober and evidence-based — no fluff.

Findings (already computed):
- Employees assessed: ${data.assessed}. Average item proficiency gap: ${data.avgGap}; items carrying a gap: ${data.itemsWithGap}; critical (C1) items with a gap: ${data.c1Gaps}.
- Top needs (ranked by gap × criticality × headcount): ${data.topNeeds.join("; ") || "none yet"}.
- Gap by domain: ${data.domainGap.join(", ") || "n/a"}.
- Triangulation with focus groups: ${data.triangulation.join("; ") || "none"}.
- Perception gap: ${data.perceptionPct}% of paired self/manager ratings diverge by 0.3 or more. Treat it as a data-quality and self-awareness signal, NOT as a training need — it does not enter the ranking.
- Non-training interventions (held out of training): ${data.nonTraining.join("; ") || "none"}.
- Net-new needs surfaced by focus groups (pending framework amendment): ${data.netNew.join("; ") || "none"}.

${ctx ? `Strategic context (captured at setup — use it ONLY to frame why the findings matter; it must NOT re-order, add to or override the gap-importance ranking above, which is the sole basis for prioritisation):
${ctx}

` : ""}Write:
- executiveOverview: 2 short paragraphs.
- topFindings: 3-5 crisp strings.
- topRecommendations: 3-5 crisp, actionable strings (distinguish training from non-training levers).
- conclusion: one short paragraph closing the report and handing off to TNI, the roadmap and the calendar.
- plan30_60_90: { d30, d60, d90 } one or two sentences each (0–30, 30–60, 60–90 days).

Return JSON: { "executiveOverview": "...", "topFindings": ["..."], "topRecommendations": ["..."], "conclusion": "...", "plan30_60_90": { "d30": "...", "d60": "...", "d90": "..." } }`;

  const res = await completeJson<TnaNarrative>(prompt, { effort: "high", maxTokens: 3500, step: "Report narrative" });
  const out: Partial<TnaNarrative> = {
    executiveOverview: res.executiveOverview || "",
    topFindings: Array.isArray(res.topFindings) ? res.topFindings.slice(0, 5) : [],
    topRecommendations: Array.isArray(res.topRecommendations) ? res.topRecommendations.slice(0, 5) : [],
  };
  if (res.conclusion) out.conclusion = res.conclusion;
  if (res.plan30_60_90?.d30) out.plan30_60_90 = { d30: res.plan30_60_90.d30 || "", d60: res.plan30_60_90.d60 || "", d90: res.plan30_60_90.d90 || "" };
  return out;
}

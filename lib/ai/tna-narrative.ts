// AI narrative for the TNA Report (BRD §8.1, §8.3): an executive overview drafted from the
// computed findings. Editable in Draft; a human approves before lock.
import "server-only";
import { completeJson } from "@/lib/ai/provider";
import type { TnaReportData } from "@/lib/analysis/tna";

/** Strategic context captured at setup (BRD v2.0 §7.1) — frames the narrative only. */
export interface StrategicContext {
  vision?: string | null;
  goals?: string | null;
  priorities?: string | null;
  standards?: string[];
}

export interface TnaNarrative {
  executiveOverview: string;
  topFindings: string[];
  topRecommendations: string[];
}

export async function generateTnaNarrative(orgName: string, data: TnaReportData, strategy?: StrategicContext): Promise<TnaNarrative> {
  const topNeeds = data.ranked.slice(0, 8).map((r) => `${r.name} (gap ${r.gap}, ${r.criticality}, ${r.headcount} people, ${r.band} priority)`).join("; ");
  const tri = data.triangulation.map((t) => `${t.direction}: ${t.name}`).join("; ");
  const ctx = [
    strategy?.vision && `Vision: ${strategy.vision}`,
    strategy?.goals && `Strategic goals: ${strategy.goals}`,
    strategy?.priorities && `Transformation priorities: ${strategy.priorities}`,
    strategy?.standards?.length && `Regulatory / standards: ${strategy.standards.join(", ")}`,
  ].filter(Boolean).join("\n");
  const prompt = `You are a training-needs consultant writing the executive overview of a TNA report for "${orgName}". Be precise, sober and evidence-based — no fluff.

Findings (already computed):
- Average proficiency gap: ${data.headline.avgGap}; material gaps: ${data.headline.materialGaps}; critical (C1) needs: ${data.headline.c1Count}; total ranked needs: ${data.headline.totalNeeds}.
- Top needs (ranked by gap × criticality × headcount): ${topNeeds || "none yet"}.
- Gap by domain: ${data.domainGap.map((d) => `${d.domain} ${d.gap}`).join(", ") || "n/a"}.
- Triangulation with focus groups: ${tri || "none"}.
- Perception gap (self vs manager): treat it as a data-quality and self-awareness signal, NOT as a training need — it does not enter the ranking.
- Non-training interventions (process/tooling, held out of training): ${data.nonTraining.map((n) => `${n.name} → ${n.route}`).join("; ") || "none"}.

${ctx ? `Strategic context (captured at setup — use it ONLY to frame why the findings matter; it must NOT re-order, add to or override the gap-importance ranking above, which is the sole basis for prioritisation):
${ctx}

` : ""}Write:
- executiveOverview: 2-3 short paragraphs.
- topFindings: 3-5 crisp bullet strings.
- topRecommendations: 3-5 crisp, actionable bullet strings (distinguish training from non-training levers).

Return JSON: { "executiveOverview": "...", "topFindings": ["..."], "topRecommendations": ["..."] }`;

  const res = await completeJson<TnaNarrative>(prompt, { effort: "high", maxTokens: 3000, step: "Report narrative" });
  return {
    executiveOverview: res.executiveOverview || "",
    topFindings: Array.isArray(res.topFindings) ? res.topFindings : [],
    topRecommendations: Array.isArray(res.topRecommendations) ? res.topRecommendations : [],
  };
}

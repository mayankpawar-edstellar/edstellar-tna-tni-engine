// AI narrative for the TNA Report (BRD §8.1, §8.3): an executive overview drafted from the
// computed findings. Editable in Draft; a human approves before lock.
import "server-only";
import { completeJson } from "@/lib/ai/provider";
import type { TnaReportData } from "@/lib/analysis/tna";

export interface TnaNarrative {
  executiveOverview: string;
  topFindings: string[];
  topRecommendations: string[];
}

export async function generateTnaNarrative(orgName: string, data: TnaReportData): Promise<TnaNarrative> {
  const topNeeds = data.ranked.slice(0, 8).map((r) => `${r.name} (gap ${r.gap}, ${r.criticality}, ${r.headcount} people, ${r.band} priority)`).join("; ");
  const tri = data.triangulation.map((t) => `${t.direction}: ${t.name}`).join("; ");
  const prompt = `You are a training-needs consultant writing the executive overview of a TNA report for "${orgName}". Be precise, sober and evidence-based — no fluff.

Findings (already computed):
- Average proficiency gap: ${data.headline.avgGap}; material gaps: ${data.headline.materialGaps}; critical (C1) needs: ${data.headline.c1Count}; total ranked needs: ${data.headline.totalNeeds}.
- Top needs (ranked by gap × criticality × headcount): ${topNeeds || "none yet"}.
- Gap by domain: ${data.domainGap.map((d) => `${d.domain} ${d.gap}`).join(", ") || "n/a"}.
- Triangulation with focus groups: ${tri || "none"}.
- Non-training interventions (process/tooling, held out of training): ${data.nonTraining.map((n) => `${n.name} → ${n.route}`).join("; ") || "none"}.

Write:
- executiveOverview: 2-3 short paragraphs.
- topFindings: 3-5 crisp bullet strings.
- topRecommendations: 3-5 crisp, actionable bullet strings (distinguish training from non-training levers).

Return JSON: { "executiveOverview": "...", "topFindings": ["..."], "topRecommendations": ["..."] }`;

  const res = await completeJson<TnaNarrative>(prompt, { effort: "high", maxTokens: 3000 });
  return {
    executiveOverview: res.executiveOverview || "",
    topFindings: Array.isArray(res.topFindings) ? res.topFindings : [],
    topRecommendations: Array.isArray(res.topRecommendations) ? res.topRecommendations : [],
  };
}

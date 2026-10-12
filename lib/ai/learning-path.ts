// AI-personalised learning path (BRD §6.10): sequences an employee's prioritised gaps into steps,
// prerequisites first, capacity-paced. Abstract — a sequence of skills/competencies with an
// intervention type per step, not enrolments in named courses. AI-generated, human-reviewable.
import "server-only";
import { completeJson } from "@/lib/ai/provider";

export interface PathNeedInput {
  name: string; itemType: string; current: number; required: number; criticality: string;
}
export interface PathStep {
  order: number; title: string; itemName: string; currentLevel: number; targetLevel: number;
  intervention: string; quarter: string; prerequisite: boolean;
}

export async function generateLearningPath(
  employeeName: string, role: string, needs: PathNeedInput[], availableTrainingDays: number | null
): Promise<PathStep[]> {
  const needList = needs.map((n) => `${n.name} (${n.itemType}, current L${n.current} → required L${n.required}, ${n.criticality})`).join("; ");
  const capacity = availableTrainingDays ? `${availableTrainingDays} training days available this cycle` : "a typical training-day budget";
  const prompt = `Sequence a personalised learning path for ${employeeName} (${role}). Order the steps sensibly: foundational/prerequisite skills first, then dependent ones; highest-criticality, largest gaps earlier; pace realistically across four quarters given ${capacity}.

For each step give: title (a short development activity name), itemName (the skill/competency it closes — from the needs), currentLevel, targetLevel, intervention ("Formal training" | "On-the-job" | "Coaching" | "Mentoring"), quarter ("Q1".."Q4"), prerequisite (true if it must precede a later step).

Needs to close: ${needList}

Return JSON: { "steps": [ {"title","itemName","currentLevel","targetLevel","intervention","quarter","prerequisite"} ] } — ordered.`;

  const res = await completeJson<{ steps: Omit<PathStep, "order">[] }>(prompt, { effort: "high", maxTokens: 4000, step: "Learning-path generation" });
  return (res.steps || []).map((s, i) => ({
    order: i,
    title: s.title || s.itemName,
    itemName: s.itemName,
    currentLevel: clamp(s.currentLevel),
    targetLevel: clamp(s.targetLevel),
    intervention: s.intervention || "Formal training",
    quarter: /^Q[1-4]$/.test(s.quarter) ? s.quarter : "Q1",
    prerequisite: !!s.prerequisite,
  }));
}

/**
 * Manual / rules-based path (BRD §10.4 No-AI or step set to Manual): the same needs ordered by
 * criticality then gap size, paced two steps per quarter. No model is called.
 */
export function buildManualPath(needs: PathNeedInput[]): PathStep[] {
  const critRank = (c: string) => ({ C1: 0, C2: 1, C3: 2, C4: 3 }[c] ?? 4);
  return [...needs]
    .sort((a, b) => critRank(a.criticality) - critRank(b.criticality) || (b.required - b.current) - (a.required - a.current))
    .map((n, i) => ({
      order: i,
      title: `Develop ${n.name}`,
      itemName: n.name,
      currentLevel: clamp(n.current),
      targetLevel: clamp(n.required),
      intervention: n.criticality === "C1" ? "Formal training" : n.itemType === "competency" ? "Coaching" : "On-the-job",
      quarter: `Q${Math.min(4, Math.floor(i / 2) + 1)}`,
      prerequisite: false,
    }));
}

const clamp = (n: unknown) => Math.max(1, Math.min(4, Math.round(Number(n) || 2)));

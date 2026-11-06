// AI-personalised learning path (BRD §6.10, v2.1): sequences an employee's top prioritised gaps into
// steps — prerequisites first (framework taxonomy: same domain, lower level first), capacity-paced.
// Abstract — a sequence of skills/competencies with an intervention type per step, not enrolments in
// named courses. AI-generated (or rule-built in Manual / No-AI), human-reviewable.
// The AI only proposes the order and step titles; the structural rules (default intervention,
// prerequisites, durations, quarters, capacity spill) are applied deterministically afterwards so a
// path always obeys §6.10 whichever way it was built.
import "server-only";
import { completeJson } from "@/lib/ai/provider";
import { INTERVENTIONS, defaultIntervention, stepDuration, quarterForPriority, type OrgSettings } from "@/lib/rules";

export interface PathNeedInput {
  name: string; itemType: "skill" | "competency"; itemKey: string; domain: string | null;
  current: number; required: number; criticality: string; /** individual priority = gap × criticality weight */ priority: number;
}
export interface PathStep {
  order: number; title: string; itemName: string; itemKey: string; kind: "skill" | "competency";
  currentLevel: number; targetLevel: number; intervention: string; quarter: string;
  prerequisite: boolean; prerequisiteOrder: number | null; durationDays: number; overCapacity: boolean;
}
export interface SequenceOpts {
  capacityDays: number;
  stepDays: OrgSettings["stepDays"];
  quarterCuts: OrgSettings["quarterCuts"];
}

/** The path covers the top N gaps by individual priority (OrgSettings.pathTopGaps, BRD four to five). */
export function selectTopNeeds(needs: PathNeedInput[], n: number): PathNeedInput[] {
  return [...needs].sort((a, b) => b.priority - a.priority || (b.required - b.current) - (a.required - a.current)).slice(0, Math.max(1, n));
}

/** Foundations for a need: other selected skills in the same domain at a lower required level. */
function foundationsOf(n: PathNeedInput, pool: PathNeedInput[]): PathNeedInput[] {
  if (n.itemType !== "skill" || !n.domain) return [];
  return pool.filter((o) => o !== n && o.itemType === "skill" && o.domain === n.domain && o.required < n.required).sort((a, b) => a.required - b.required);
}

/**
 * Deterministic sequencing over a base order (priority order, or the AI's proposed order):
 * a need's taxonomy foundations are placed before it; the dependent step records "builds on step n".
 * Quarter = quarterForPriority (never before its prerequisite); steps whose cumulative days exceed
 * capacity are flagged and spill to the next quarter.
 */
export function sequenceSteps(base: PathNeedInput[], opts: SequenceOpts, ai?: Map<string, { title?: string; intervention?: string }>): PathStep[] {
  const placed: PathNeedInput[] = [];
  const place = (n: PathNeedInput) => {
    if (placed.includes(n)) return;
    foundationsOf(n, base).forEach(place);
    placed.push(n);
  };
  base.forEach(place);

  // Base quarter from individual priority; a foundation is pulled forward to its earliest dependent
  // so a high-priority gap is not delayed by its (lower-priority) prerequisite.
  const baseQ = new Map(placed.map((n) => [n, Number(quarterForPriority(n.priority, opts.quarterCuts).slice(1))]));
  for (let k = placed.length - 1; k >= 0; k--) {
    const n = placed[k];
    foundationsOf(n, base).forEach((f) => baseQ.set(f, Math.min(baseQ.get(f)!, baseQ.get(n)!)));
  }

  const steps: PathStep[] = [];
  let used = 0;
  placed.forEach((n, i) => {
    // Nearest earlier step in the same domain at a lower level = the one this step builds on.
    const fIdx = [...placed.slice(0, i)].map((p, j) => ({ p, j })).reverse().find(({ p }) => foundationsOf(n, base).includes(p))?.j ?? null;
    const hint = ai?.get(n.itemKey);
    const intervention = hint?.intervention && (INTERVENTIONS as readonly string[]).includes(hint.intervention) ? hint.intervention : defaultIntervention(n.itemType, Math.round(n.required));
    const durationDays = stepDuration(intervention, opts.stepDays);
    let q = baseQ.get(n)!;
    if (fIdx != null) q = Math.max(q, Number(steps[fIdx].quarter.slice(1)));
    used += durationDays;
    const overCapacity = used > opts.capacityDays;
    if (overCapacity) q = Math.min(4, q + 1);
    if (fIdx != null) steps[fIdx].prerequisite = true;
    steps.push({
      order: i, title: hint?.title || `Develop ${n.name}`, itemName: n.name, itemKey: n.itemKey, kind: n.itemType,
      currentLevel: Math.round(n.current * 10) / 10, targetLevel: clamp(n.required), intervention, quarter: `Q${q}`,
      prerequisite: false, prerequisiteOrder: fIdx != null ? fIdx + 1 : null, durationDays, overCapacity,
    });
  });
  return steps;
}

export async function generateLearningPath(employeeName: string, role: string, needs: PathNeedInput[], opts: SequenceOpts): Promise<PathStep[]> {
  const needList = needs.map((n) => `${n.name} [key ${n.itemKey}] (${n.itemType}${n.domain ? `, domain ${n.domain}` : ""}, current ${n.current} → required L${n.required}, ${n.criticality}, priority ${n.priority.toFixed(1)})`).join("; ");
  const prompt = `Sequence a personalised learning path for ${employeeName} (${role}). Order the steps sensibly: foundational skills first (same domain, lower level before higher), then dependent ones; highest-priority gaps earlier. ${opts.capacityDays} training days are available this cycle.

For each step give: itemKey (from the needs), title (a short development activity name — abstract, not a named course), intervention (one of: ${INTERVENTIONS.map((i) => `"${i}"`).join(", ")}).

Needs to close: ${needList}

Return JSON: { "steps": [ {"itemKey","title","intervention"} ] } — ordered, one per need.`;

  const res = await completeJson<{ steps: { itemKey?: string; itemName?: string; title?: string; intervention?: string }[] }>(prompt, { effort: "high", maxTokens: 3000, step: "Learning-path generation" });
  const hints = new Map<string, { title?: string; intervention?: string }>();
  const order: PathNeedInput[] = [];
  for (const s of res.steps || []) {
    const n = needs.find((x) => x.itemKey === s.itemKey) ?? needs.find((x) => x.name === s.itemName);
    if (!n || order.includes(n)) continue;
    order.push(n);
    hints.set(n.itemKey, { title: s.title, intervention: s.intervention });
  }
  needs.forEach((n) => { if (!order.includes(n)) order.push(n); }); // never drop a prioritised gap
  return sequenceSteps(order, opts, hints);
}

/**
 * Manual / rules-based path (BRD §10.4 No-AI or step set to Manual): the same top needs in priority
 * order through the same sequencing rules. No model is called.
 */
export function buildManualPath(needs: PathNeedInput[], opts: SequenceOpts): PathStep[] {
  return sequenceSteps(needs, opts);
}

const clamp = (n: unknown) => Math.max(1, Math.min(4, Math.round(Number(n) || 2)));

// Survey question wording (BRD §6.4). Shared by the live rating form and the configure-screen
// preview so both show the same full-sentence questions. Client-safe (no server-only imports).

/** Who the question is about: the respondent themself, or a named subject (manager rating). */
export interface QuestionSubject { self: boolean; firstName?: string }

// One angle per rating when a skill is asked more than once (Survey.qPerSkill); cycles past the end.
const SKILL_PROMPTS: ((s: string, p: { poss: string; can: string; could: string; does: string; their: string }) => string)[] = [
  (s, p) => `How would you rate ${p.poss} current proficiency in ${s}?`,
  (s, p) => `How confidently ${p.can} apply ${s} independently, without guidance?`,
  (s, p) => `How well ${p.could} handle complex or unfamiliar situations involving ${s}?`,
  (s, p) => `How effectively ${p.could} coach or guide others in ${s}?`,
  (s, p) => `How consistently ${p.does} apply ${s} to the standard ${p.their} role expects?`,
];

/** The k-th proficiency question for a skill (k < qPerSkill). */
export function skillQuestion(skill: string, k: number, who: QuestionSubject): string {
  const n = who.firstName || "they";
  const p = who.self
    ? { poss: "your", can: "can you", could: "could you", does: "do you", their: "your" }
    : { poss: `${n}’s`, can: `can ${n}`, could: `could ${n}`, does: `does ${n}`, their: "their" };
  return SKILL_PROMPTS[k % SKILL_PROMPTS.length](skill, p);
}

// Behavioural statements used when a competency has fewer authored statements than the survey asks.
const COMP_FALLBACKS: ((c: string) => string)[] = [
  (c) => `Consistently demonstrates ${c} in day-to-day work`,
  (c) => `Applies ${c} effectively under pressure or tight deadlines`,
  (c) => `Adapts their approach to ${c} to suit different situations`,
  (c) => `Seeks feedback to improve their ${c}`,
  (c) => `Helps colleagues develop their ${c}`,
  (c) => `Sets an example of strong ${c} for others`,
];

/** Exactly n behavioural statements: the competency's own first, padded with generic ones. */
export function compStatements(name: string, base: string[], n: number): string[] {
  const own = base.filter(Boolean);
  const c = name.toLowerCase();
  const out = own.slice(0, n);
  for (let i = 0; out.length < n; i++) {
    const st = i < COMP_FALLBACKS.length ? COMP_FALLBACKS[i](c) : `${COMP_FALLBACKS[i % COMP_FALLBACKS.length](c)} (${i + 1})`;
    if (!out.includes(st)) out.push(st);
  }
  return out;
}

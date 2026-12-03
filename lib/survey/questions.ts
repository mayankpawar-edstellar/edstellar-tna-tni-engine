// Survey question wording (BRD §6.4). Shared by the live rating form and the configure-screen
// preview so both show the same full-sentence questions. Client-safe (no server-only imports).
import { translate, tx, type TFn } from "@/lib/i18n/config";

/** Who the question is about: the respondent themself, or a named subject (manager rating). */
export interface QuestionSubject { self: boolean; firstName?: string }

// One angle per rating when a skill is asked more than once (Survey.qPerSkill); cycles past the end.
// Whole sentences per subject so each language can order the words its own way.
const SKILL_PROMPTS_SELF = [
  tx("How would you rate your current proficiency in {skill}?"),
  tx("How confidently can you apply {skill} independently, without guidance?"),
  tx("How well could you handle complex or unfamiliar situations involving {skill}?"),
  tx("How effectively could you coach or guide others in {skill}?"),
  tx("How consistently do you apply {skill} to the standard your role expects?"),
];
const SKILL_PROMPTS_OTHER = [
  tx("How would you rate {name}’s current proficiency in {skill}?"),
  tx("How confidently can {name} apply {skill} independently, without guidance?"),
  tx("How well could {name} handle complex or unfamiliar situations involving {skill}?"),
  tx("How effectively could {name} coach or guide others in {skill}?"),
  tx("How consistently does {name} apply {skill} to the standard their role expects?"),
];

/** The k-th proficiency question for a skill (k < qPerSkill). Pass the caller's `t` to translate. */
export function skillQuestion(skill: string, k: number, who: QuestionSubject, t: TFn = (en, v) => translate({}, en, v)): string {
  const list = who.self ? SKILL_PROMPTS_SELF : SKILL_PROMPTS_OTHER;
  return t(list[k % list.length], { skill, name: who.firstName || t("they") });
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

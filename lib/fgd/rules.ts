// Focus-group vocabulary and pure helpers (BRD v2.1 §6.6/§6.7) — client-safe, shared by the FGD
// screens, the FGD API, AI synthesis and Consolidation so every surface uses the same values.
import { tx } from "@/lib/i18n/config";

/** Observation / theme root cause — exact BRD wording. */
export const ROOT_CAUSES = [tx("Skill or knowledge"), tx("Tooling"), tx("Process"), tx("Staffing or capacity"), tx("Leadership or culture"), tx("External")] as const;
/** Observation direction (NOT the theme verdict). */
export const DIRECTIONS = [tx("Gap"), tx("Strength"), tx("Emerging need")] as const;
export const SEVERITIES = [tx("High"), tx("Medium"), tx("Low")] as const;
/** Theme-level verdict — the survey relation that triangulation and Reclassify act on. */
export const VERDICTS = [tx("Corroborates"), tx("Contradicts"), tx("Extends")] as const;
export const FG_STATUSES = [tx("Scheduled"), tx("Invited"), tx("Done")] as const;
export const DEFAULT_PARTICIPANT_ROLE = "Participant";
export const DEFAULT_TARGET_SIZE = 8;

export function normRootCause(v: string | null | undefined): string {
  if (!v) return "Skill or knowledge";
  if (/^skill\s*(\/|or)\s*knowledge$/i.test(v.trim())) return "Skill or knowledge";
  return (ROOT_CAUSES as readonly string[]).includes(v) ? v : "Skill or knowledge";
}

/** Parse a JSON string array column (Theme.affected*Json) safely. */
export function parseList(json: string | null | undefined): string[] {
  if (!json) return [];
  try { const v = JSON.parse(json); return Array.isArray(v) ? v.map(String).filter(Boolean) : []; } catch { return []; }
}

/** Observations link to a theme through their canonical item (net-new observations → net-new themes). */
export function sameItem(obs: { linkedItemName: string; linkedItemType: string }, theme: { linkedItemName: string; linkedItemType: string }): boolean {
  if (obs.linkedItemType === "net-new" || theme.linkedItemType === "net-new") return obs.linkedItemType === "net-new" && theme.linkedItemType === "net-new";
  return obs.linkedItemName.trim().toLowerCase() === theme.linkedItemName.trim().toLowerCase();
}

const lc = (s: string | null | undefined) => (s ?? "").trim().toLowerCase();

/**
 * Decision 2 (cohort-level attribution): does a theme concern this person? True when the person's
 * department, role or level is among the theme's structured affected cohort. When the theme carries
 * no structured cohort, fall back to the departments of the groups that raised it.
 */
export function themeConcerns(
  theme: { departments: string[]; roles: string[]; levels: string[] },
  person: { department: string | null; role: string | null; level: string | null },
  fallbackDepartments: string[] = [],
): boolean {
  const has = (list: string[], v: string | null) => !!v && list.some((x) => lc(x) === lc(v));
  const structured = theme.departments.length + theme.roles.length + theme.levels.length > 0;
  if (structured) return has(theme.departments, person.department) || has(theme.roles, person.role) || has(theme.levels, person.level);
  return has(fallbackDepartments, person.department);
}

/** Merge the invite template's placeholders: [name] [cycle] [duration] [date] [time] [location] [facilitator]. */
export function mergeInvite(template: string, v: { name: string; cycle: string; duration: number | string; date: string; time: string; location: string; facilitator: string }): string {
  const map: Record<string, string> = {
    name: v.name, cycle: v.cycle, duration: String(v.duration), date: v.date || "[date]", time: v.time || "[time]",
    location: v.location || "[location]", facilitator: v.facilitator || "TBC",
  };
  return template.replace(/\[(name|cycle|duration|date|time|location|facilitator)\]/gi, (_, k: string) => map[k.toLowerCase()]);
}

/** Personal names found in an evidence note (full names, or a capitalised first name of 3+ letters). */
export function namesIn(note: string, people: string[]): string[] {
  const hits = new Set<string>();
  const low = note.toLowerCase();
  for (const full of people) {
    const name = full.trim();
    if (!name) continue;
    if (name.includes(" ") && low.includes(name.toLowerCase())) { hits.add(name); continue; }
    const first = name.split(/\s+/)[0];
    if (first.length >= 3 && new RegExp(`(^|[^A-Za-z])${first.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}([^A-Za-z]|$)`).test(note)) hits.add(first);
  }
  return [...hits];
}

export const isEmail = (s: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s.trim());

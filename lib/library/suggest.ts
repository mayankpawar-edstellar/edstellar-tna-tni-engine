// Library suggestions (AI step "Library suggestions", BRD §10.4 governed): which published library
// items the organisation's roles are missing, mapped to roles at a suggested level. A draft for the
// Programme Admin to accept item by item — nothing is applied automatically.
//  - AI path: the model reads the role catalogue (titles, departments, levels, current items) and
//    the candidate items, and proposes only clear gaps with a one-line reason.
//  - Rules path (Manual / No-AI / Air-gapped): industry-pack items not yet in the framework, mapped
//    to roles of a listed role type whose title / department shares a meaningful word with the item,
//    at the library's suggested level.
// Only role titles and item names go to the model — no personal data.
import "server-only";
import { prisma } from "@/lib/db/prisma";
import { completeJson } from "@/lib/ai/provider";
import { publishedItems, frameworkIndex, matchItem } from "@/lib/library/store";
import { appliesTo, type LibraryItemView } from "@/lib/library/types";
import { tx } from "@/lib/i18n/config";

export interface Suggestion {
  itemId: string; name: string; kind: "competency" | "skill"; scope: string; definition: string | null;
  suggestedLevel: number; suggestedCrit: string;
  roles: { roleId: string; title: string; level: number }[];
  reason: string;
}

const MAX_ROLES = 80, MAX_SUGGESTIONS = 30;

async function context(organisationId: string, industry: string | null) {
  const [items, idx, roles] = await Promise.all([
    publishedItems(),
    frameworkIndex(organisationId),
    prisma.role.findMany({
      where: { organisationId },
      include: { roleSkills: { include: { skill: { select: { name: true } } } }, roleCompetencies: { include: { competency: { select: { name: true } } } } },
      orderBy: { title: "asc" },
    }),
  ]);
  const candidates = items.filter((i) => appliesTo(i, industry) && !matchItem(i, idx));
  return { candidates, roles };
}

// Words too generic to tie an item to a role ("Operations Manager" ↔ "Operations Excellence").
const STOP = new Set(["and", "the", "for", "with", "of", "in", "to", "a", "an", "on", "management", "manager", "management", "executive", "officer", "lead", "leader", "senior", "junior", "head", "associate", "assistant", "specialist", "analyst", "coordinator", "supervisor", "team", "staff", "skills", "skill", "operations", "operation", "general", "business", "services", "service", "practice", "awareness", "compliance", "planning", "control", "systems", "system"]);
const words = (t: string) => new Set((t.toLowerCase().match(/[a-z0-9]+/g) || []).map((w) => (w.length > 4 && w.endsWith("s") ? w.slice(0, -1) : w)).filter((w) => w.length > 2 && !STOP.has(w)));

export function rulesSuggestions(candidates: LibraryItemView[], roles: { id: string; title: string; type: string | null; department: string | null }[]): Suggestion[] {
  const roleWords = roles.map((r) => ({ r, w: words(`${r.title} ${r.department || ""}`) }));
  return candidates
    .filter((i) => i.scope === "industry")
    .map((i) => {
      // A role fits when its type is one the item lists AND its title / department shares a
      // meaningful word with the item (name, domain or definition). Otherwise it is left unmapped.
      const iw = words(`${i.name} ${i.domain || ""} ${i.definition || ""}`);
      const fits = roleWords.filter(({ r, w }) => (!i.roleTypes.length || (r.type && i.roleTypes.includes(r.type))) && [...w].some((x) => iw.has(x))).map(({ r }) => r);
      return {
        itemId: i.id, name: i.name, kind: i.kind, scope: i.scope, definition: i.definition, suggestedLevel: i.suggestedLevel, suggestedCrit: i.suggestedCrit,
        roles: fits.map((r) => ({ roleId: r.id, title: r.title, level: i.suggestedLevel })),
        reason: fits.length ? (fits.length === 1 ? tx("Industry-pack item; matches this role's title or department") : tx("Industry-pack item; matches these roles' title or department")) : tx("Industry-pack item not yet in your framework — no role clearly matches; map it by hand"),
      };
    })
    .sort((a, b) => Number(b.roles.length > 0) - Number(a.roles.length > 0) || a.suggestedCrit.localeCompare(b.suggestedCrit) || b.roles.length - a.roles.length || a.name.localeCompare(b.name))
    .slice(0, MAX_SUGGESTIONS);
}

export async function suggestLibraryItems(organisationId: string, orgName: string, industry: string | null, useAi: boolean): Promise<{ method: "ai" | "rules"; suggestions: Suggestion[]; candidates: number }> {
  const { candidates, roles } = await context(organisationId, industry);
  if (!candidates.length) return { method: useAi ? "ai" : "rules", suggestions: [], candidates: 0 };
  if (!useAi || !roles.length) return { method: "rules", suggestions: rulesSuggestions(candidates, roles), candidates: candidates.length };

  const R = roles.slice(0, MAX_ROLES);
  const roleLines = R.map((r, i) => {
    const have = [...r.roleSkills.map((x) => x.skill.name), ...r.roleCompetencies.map((x) => x.competency.name)].slice(0, 14);
    return `R${i}: ${r.title}${r.department ? ` | ${r.department}` : ""}${r.jobLevel ? ` | level ${r.jobLevel}` : ""}${r.type ? ` | ${r.type}` : ""} | has: ${have.join(", ") || "—"}`;
  });
  const itemLines = candidates.map((c, i) => `I${i}: [${c.kind}] ${c.name} — ${(c.definition || "").slice(0, 140)}${c.roleTypes.length ? ` (typical: ${c.roleTypes.join("/")})` : ""}`);
  const prompt = `You help an L&D team at "${orgName}"${industry ? ` (${industry})` : ""} complete their skills & competency framework from a curated library.

Roles in the framework (id: title | department | level | role type | items it already requires):
${roleLines.join("\n")}

Library items NOT yet in the framework (id: [kind] name — definition):
${itemLines.join("\n")}

Pick only clear, material gaps: library items these roles plausibly need but the framework does not cover (also not under a different name). Prefer safety-critical, regulatory and core-operational items for this industry. For each pick, list the roles that need it and the required proficiency level 1–4 (1 Awareness, 2 Working, 3 Practitioner, 4 Expert) for that role, and give a one-sentence reason grounded in the roles. At most ${MAX_SUGGESTIONS} items; fewer is fine. Do not invent ids.

Return JSON only: {"suggestions":[{"item":"I3","roles":[{"role":"R0","level":3}],"reason":"..."}]}`;
  const out = await completeJson<{ suggestions?: { item?: string; roles?: { role?: string; level?: number }[]; reason?: string }[] }>(prompt, { step: "Library suggestions", effort: "medium", maxTokens: 6000 });
  const seen = new Set<string>();
  const suggestions: Suggestion[] = [];
  for (const s of out.suggestions || []) {
    const c = candidates[Number(String(s.item || "").replace(/^I/i, ""))];
    if (!c || seen.has(c.id)) continue;
    seen.add(c.id);
    const mapped = (s.roles || []).map((x) => {
      const r = R[Number(String(x.role || "").replace(/^R/i, ""))];
      const lv = Math.round(Number(x.level));
      return r ? { roleId: r.id, title: r.title, level: lv >= 1 && lv <= 4 ? lv : c.suggestedLevel } : null;
    }).filter((x): x is NonNullable<typeof x> => !!x);
    const uniq = [...new Map(mapped.map((m) => [m.roleId, m])).values()];
    suggestions.push({ itemId: c.id, name: c.name, kind: c.kind, scope: c.scope, definition: c.definition, suggestedLevel: c.suggestedLevel, suggestedCrit: c.suggestedCrit, roles: uniq, reason: String(s.reason || "").slice(0, 300) });
    if (suggestions.length >= MAX_SUGGESTIONS) break;
  }
  return { method: "ai", suggestions, candidates: candidates.length };
}

// Setup completion + field validation shared by the wizard (client) and /api/setup (server) so the
// messages are identical (BRD v2.1 §7.1). Pure.

export const SETUP_MISSING_PREFIX = "Cannot complete — required: ";

/** Items that must be set before setup can complete, in display order. */
export function setupMissing(d: { name?: unknown; cycleName?: unknown; industry?: unknown; hierarchyShape?: unknown; operatingModel?: unknown }): string[] {
  const set = (v: unknown) => typeof v === "string" && v.trim() !== "";
  const out: string[] = [];
  if (!set(d.name)) out.push("organisation name");
  if (!set(d.cycleName)) out.push("cycle name");
  if (!set(d.industry)) out.push("industry");
  if (!set(d.hierarchyShape)) out.push("hierarchy shape");
  if (!set(d.operatingModel)) out.push("operating model");
  return out;
}

export const HEADCOUNT_MSG = "Employees in scope must be a positive whole number";
export const CYCLE_MSG = "The cycle end date must be after the start date";

/** "1,200" → 1200; anything that is not a positive whole number → null. */
export function parseHeadcount(v: string): number | null {
  const t = v.replace(/[,\s_]/g, "");
  if (!/^\d+$/.test(t)) return null;
  const n = Number(t);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

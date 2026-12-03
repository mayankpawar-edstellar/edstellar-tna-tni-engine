// Setup completion + field validation shared by the wizard (client) and /api/setup (server) so the
// messages are identical (BRD v2.1 §7.1). Pure.
import { tx } from "@/lib/i18n/config";

export const SETUP_MISSING_PREFIX = tx("Cannot complete — required: ");

/** Items that must be set before setup can complete, in display order. */
export function setupMissing(d: { name?: unknown; cycleName?: unknown; industry?: unknown; hierarchyShape?: unknown; operatingModel?: unknown }): string[] {
  const set = (v: unknown) => typeof v === "string" && v.trim() !== "";
  const out: string[] = [];
  if (!set(d.name)) out.push(tx("organisation name"));
  if (!set(d.cycleName)) out.push(tx("cycle name"));
  if (!set(d.industry)) out.push(tx("industry"));
  if (!set(d.hierarchyShape)) out.push(tx("hierarchy shape"));
  if (!set(d.operatingModel)) out.push(tx("operating model"));
  return out;
}

export const HEADCOUNT_MSG = tx("Employees in scope must be a positive whole number");
export const CYCLE_MSG = tx("The cycle end date must be after the start date");

/** "1,200" → 1200; anything that is not a positive whole number → null. */
export function parseHeadcount(v: string): number | null {
  const t = v.replace(/[,\s_]/g, "");
  if (!/^\d+$/.test(t)) return null;
  const n = Number(t);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

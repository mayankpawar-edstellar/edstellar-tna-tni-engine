// Client-safe aggregations over the Gap Analysis records (BRD §6.8). Same formulas as the server
// engine (lib/analysis/gaps.ts aggregateByItem / itemCoverage / perceptionByDepartment), applied to the
// filtered in-scope records so every figure follows the active filters.
import { coverageBand, perceptionClass, type PerceptionClass } from "@/lib/rules";
import type { GapData, GapRecord, GapEmployee, GapItemMeta } from "@/components/gaps/data";

export const avg = (a: number[]) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0);
export const round1 = (n: number) => Math.round(n * 10) / 10;

export interface ItemRow extends GapItemMeta {
  avgRequired: number; avgCurrent: number; gap: number;
  headcount: number; // affected: employees carrying a gap
  rated: number; inScope: number; coverage: number; lowConfidence: boolean;
  reqLevels: number[];
}

/** One row per item over the filtered records; coverage = rated ÷ in-scope headcount (filtered roster). */
export function itemRows(data: GapData, records: GapRecord[], roster: GapEmployee[], type: "skill" | "competency"): ItemRow[] {
  const meta = new Map(data.items.map((i) => [i.key, i]));
  const by = new Map<string, GapRecord[]>();
  records.forEach((r) => { if (r.t === type) { const a = by.get(r.k) || []; a.push(r); by.set(r.k, a); } });
  const inScope = new Map<string, number>();
  roster.forEach((e) => Object.keys(data.roleItems[e.role] || {}).forEach((k) => inScope.set(k, (inScope.get(k) || 0) + 1)));
  const rows: ItemRow[] = [];
  for (const [k, g] of by) {
    const m = meta.get(k);
    if (!m) continue;
    const req = avg(g.map((x) => x.req)), cur = avg(g.map((x) => x.cur));
    const rated = new Set(g.map((x) => x.e)).size, n = inScope.get(k) || 0;
    const coverage = n ? Math.round((rated / n) * 100) : 0;
    rows.push({
      ...m, avgRequired: round1(req), avgCurrent: round1(cur), gap: round1(Math.max(0, req - cur)),
      headcount: g.filter((x) => x.gap > 0).length, rated, inScope: n, coverage, lowConfidence: coverageBand(coverage).lowConfidence,
      reqLevels: [...new Set(g.map((x) => x.req))].sort(),
    });
  }
  return rows.sort((a, b) => b.gap - a.gap || a.name.localeCompare(b.name));
}

export interface PercRow { key: string; label: string; avgSelf: number; avgManager: number; delta: number; cls: PerceptionClass | null; n: number }

/** Paired comparisons only (no perception without a manager rating); manager = ORIGINAL rating. */
export function perceptionGroups(records: GapRecord[], keyOf: (r: GapRecord) => string, labelOf: (key: string) => string): PercRow[] {
  const map = new Map<string, GapRecord[]>();
  records.filter((r) => r.self != null && r.mgrO != null).forEach((r) => { const k = keyOf(r); const a = map.get(k) || []; a.push(r); map.set(k, a); });
  return [...map.entries()].map(([key, g]) => {
    const s = avg(g.map((x) => x.self!)), m = avg(g.map((x) => x.mgrO!));
    const delta = round1(s - m);
    return { key, label: labelOf(key), avgSelf: round1(s), avgManager: round1(m), delta, cls: perceptionClass(delta), n: g.length };
  }).sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta) || a.label.localeCompare(b.label));
}

/** Share of paired comparisons in each class (0.3 threshold). */
export function perceptionShare(records: GapRecord[]): { aligned: number; over: number; under: number; paired: number } {
  const paired = records.filter((r) => r.self != null && r.mgrO != null);
  let over = 0, under = 0;
  paired.forEach((r) => { const c = perceptionClass(r.self! - r.mgrO!); if (c === "Over-confident") over++; else if (c === "Under-confident") under++; });
  const pct = (n: number) => (paired.length ? Math.round((n / paired.length) * 100) : 0);
  return { aligned: pct(paired.length - over - under), over: pct(over), under: pct(under), paired: paired.length };
}

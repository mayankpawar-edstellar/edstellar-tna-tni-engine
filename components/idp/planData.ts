// Server-side development-plan builder (BRD §6.10, v2.1) shared by IdpView, the plan export and
// /api/idp. Individual priority = gap × criticality weight; the top OrgSettings.idpActiveCap gaps are
// active, the rest a deferred watch list. Default action / quarter come from the shared rules
// (lib/rules defaultIntervention, quarterForPriority) and may be overridden on the IdpItem.
import "server-only";
import { prisma } from "@/lib/db/prisma";
import { priorityScore, type EmployeeGap } from "@/lib/analysis/gaps";
import { defaultIntervention, quarterForPriority, gapBand, GAP_BANDS, type OrgSettings } from "@/lib/rules";

export type IdpStatus = "Not started" | "In progress" | "Done";
export const IDP_STATUSES: IdpStatus[] = ["Not started", "In progress", "Done"];

export interface PlanLine {
  itemType: "skill" | "competency"; itemKey: string; name: string;
  current: number; required: number; self: number | null; gap: number;
  criticality: string; criticalityDefaulted: boolean; requiredDefaulted: boolean;
  priority: number; band: "High" | "Medium" | "Low"; bandCls: string;
  action: string; defaultAction: string; quarter: string;
  status: IdpStatus; proposedStatus: string | null; updatedByName: string | null;
}
export interface IndividualPlan {
  id: string; name: string; role: string; dept: string; level: string; manager: string | null; managerId: string | null;
  active: PlanLine[]; deferred: PlanLine[];
}

const round1 = (n: number) => Math.round(n * 10) / 10;

/** Build individual plans for every employee in `gaps` (gap > 0 records only). */
export async function buildIndividualPlans(organisationId: string, gaps: EmployeeGap[], settings: OrgSettings): Promise<IndividualPlan[]> {
  const open = gaps.filter((g) => g.gap > 0);
  const empIds = [...new Set(open.map((g) => g.employeeId))];
  if (empIds.length === 0) return [];
  const [emps, items] = await Promise.all([
    prisma.employee.findMany({ where: { id: { in: empIds } }, select: { id: true, jobLevel: true, managerId: true, manager: { select: { fullName: true } } } }),
    prisma.idpItem.findMany({ where: { organisationId, employeeId: { in: empIds } } }),
  ]);
  const meta = new Map(emps.map((e) => [e.id, e]));
  const saved = new Map(items.map((i) => [`${i.employeeId}:${i.itemType}:${i.itemKey}`, i]));

  const grouped = new Map<string, EmployeeGap[]>();
  open.forEach((g) => grouped.set(g.employeeId, [...(grouped.get(g.employeeId) || []), g]));
  return [...grouped.entries()].map(([id, gs]) => {
    const scored = gs.map((g) => ({ g, priority: priorityScore(g.gap, g.criticality) })).sort((a, b) => b.priority - a.priority || b.g.gap - a.g.gap);
    const maxP = Math.max(0, ...scored.map((s) => s.priority));
    const lines: PlanLine[] = scored.map(({ g, priority }) => {
      const r = maxP ? priority / maxP : 0;
      const [band, bandCls] = r >= 0.5 ? ["High", "hi"] as const : r >= 0.2 ? ["Medium", "mod"] as const : ["Low", "ok"] as const;
      const s = saved.get(`${id}:${g.itemType}:${g.itemKey}`);
      const defaultAction = defaultIntervention(g.itemType, Math.round(g.required));
      return {
        itemType: g.itemType, itemKey: g.itemKey, name: g.name, current: round1(g.current), required: g.required, self: g.self, gap: round1(g.gap),
        criticality: g.criticality, criticalityDefaulted: g.criticalityDefaulted, requiredDefaulted: g.requiredDefaulted,
        priority: round1(priority), band, bandCls, action: s?.action || defaultAction, defaultAction,
        quarter: s?.quarter || quarterForPriority(priority, settings.quarterCuts),
        status: ((s?.status as IdpStatus) || "Not started"), proposedStatus: s?.proposedStatus ?? null, updatedByName: s?.updatedByName ?? null,
      };
    });
    const m = meta.get(id);
    const first = gs[0];
    const cap = Math.max(1, settings.idpActiveCap);
    return {
      id, name: first.employeeName, role: first.role, dept: first.department, level: m?.jobLevel ?? first.level,
      manager: m?.manager?.fullName ?? null, managerId: m?.managerId ?? null,
      active: lines.slice(0, cap), deferred: lines.slice(cap),
    };
  }).sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * §11.4 (managerRatingVisible off) — the employee's own plan must not reveal the manager rating:
 * drop the anchored current level, the exact gap (kept only as its band floor) and the numeric
 * priority (the band stays).
 */
export function redactPlan(p: IndividualPlan): IndividualPlan {
  const red = (l: PlanLine): PlanLine => {
    const b = gapBand(l.gap);
    const floor = GAP_BANDS.find((x) => x.key === b.key)?.min ?? 0;
    return { ...l, current: -1, gap: Number.isFinite(floor) ? floor : 0, priority: 0 };
  };
  return { ...p, active: p.active.map(red), deferred: p.deferred.map(red) };
}

export function planProgress(p: IndividualPlan) {
  const done = p.active.filter((x) => x.status === "Done").length;
  const inProgress = p.active.filter((x) => x.status === "In progress").length;
  return { active: p.active.length, inProgress, done, pct: p.active.length ? Math.round((done / p.active.length) * 100) : 0 };
}

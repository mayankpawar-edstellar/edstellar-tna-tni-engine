// Server-side learning-path payload shared by PathsView and GET /api/paths (BRD §6.10, v2.1):
// steps with kind, duration, quarter, prerequisite ("builds on step n"), modified / manual flags,
// pending employee proposals, and the capacity check (days used vs available, over-capacity flag).
import "server-only";
import { prisma } from "@/lib/db/prisma";
import { computeEmployeeGaps, type EmployeeGap } from "@/lib/analysis/gaps";
import { getOrgSettings } from "@/lib/settings";
import { gapBand, GAP_BANDS, type OrgSettings } from "@/lib/rules";

export interface PathStepView {
  id: string; order: number; title: string; itemName: string; itemKey: string | null; kind: string;
  currentLevel: number; targetLevel: number; intervention: string; quarter: string | null; durationDays: number;
  prerequisite: boolean; prerequisiteOrder: number | null; status: string; isModified: boolean; overCapacity: boolean;
  /** Employee's own self rating and current gap for the item (for the restricted employee view). */
  self: number | null; gap: number | null;
  proposal: { values: { intervention?: string; targetLevel?: number; quarter?: string }; status: string; by: string | null } | null;
}
export interface PathPayload { steps: PathStepView[]; capacityDays: number; daysUsed: number; gapCount: number }

export async function loadPath(organisationId: string, employeeId: string, opts: { gaps?: EmployeeGap[]; settings?: OrgSettings } = {}): Promise<PathPayload> {
  const settings = opts.settings ?? (await getOrgSettings(organisationId));
  const [path, emp, gaps] = await Promise.all([
    prisma.learningPath.findUnique({ where: { organisationId_employeeId: { organisationId, employeeId } }, include: { steps: { orderBy: { order: "asc" } } } }),
    prisma.employee.findUnique({ where: { id: employeeId }, select: { availableTrainingDays: true } }),
    opts.gaps ? Promise.resolve(opts.gaps) : computeEmployeeGaps(organisationId),
  ]);
  const mine = gaps.filter((g) => g.employeeId === employeeId);
  const byKey = new Map(mine.map((g) => [g.itemKey, g]));
  const byName = new Map(mine.map((g) => [g.name, g]));
  const capacityDays = emp?.availableTrainingDays ?? settings.capacityDays;
  let used = 0;
  const steps: PathStepView[] = (path?.steps ?? []).map((s) => {
    used += s.durationDays;
    const g = (s.itemKey ? byKey.get(s.itemKey) : undefined) ?? byName.get(s.itemName);
    let proposal: PathStepView["proposal"] = null;
    if (s.proposedJson && s.proposalStatus) { try { proposal = { values: JSON.parse(s.proposedJson), status: s.proposalStatus, by: s.proposedByName }; } catch { proposal = null; } }
    return {
      id: s.id, order: s.order, title: s.title, itemName: s.itemName, itemKey: s.itemKey, kind: s.kind,
      currentLevel: s.currentLevel, targetLevel: s.targetLevel, intervention: s.intervention, quarter: s.quarter, durationDays: s.durationDays,
      prerequisite: s.prerequisite, prerequisiteOrder: s.prerequisiteOrder, status: s.status, isModified: s.isModified,
      overCapacity: used > capacityDays, self: g?.self ?? null, gap: g ? g.gap : null, proposal,
    };
  });
  return { steps, capacityDays, daysUsed: used, gapCount: new Set(steps.map((s) => s.itemKey ?? s.itemName)).size };
}

/**
 * §11.4 (managerRatingVisible off): strip the anchored current level and the exact gap — either can
 * reveal the manager rating. The gap is replaced by its band's lower bound so only the band survives.
 */
export function redactForEmployee(p: PathPayload): PathPayload {
  return { ...p, steps: p.steps.map((s) => ({ ...s, currentLevel: -1, gap: bandFloor(s.gap) })) };
}
export function bandFloor(gap: number | null): number | null {
  if (gap == null) return null;
  const b = gapBand(gap);
  const min = GAP_BANDS.find((x) => x.key === b.key)?.min ?? 0;
  return Number.isFinite(min) ? min : 0;
}

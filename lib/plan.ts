// Plans. A Free trial organisation is approved instantly and can run the cycle up to and including
// Consolidation; everything after it (gap analysis, the TNA report, TNI, plans, paths, roadmap,
// calendar and their portal views) is locked behind "Upgrade to Enterprise". Enterprise is
// activated by Edstellar once payment is confirmed (Edstellar portal).
import "server-only";
import { currentTenant, tenantInfo, platformDb } from "@/lib/db/prisma";
import { tx } from "@/lib/i18n/config";

export type Plan = "trial" | "enterprise";
export const PLANS: Plan[] = ["trial", "enterprise"];

/** Screens a Free trial cannot open (everything after Consolidation, in every portal). */
export const TRIAL_LOCKED_VIEWS = new Set([
  "gaps", "tna", "tni", "idp", "paths", "roadmap", "calendar", "analytics",
  "mgr_gaps", "mgr_plans", "mgr_paths",
  "dh_gaps", "dh_plans", "dh_paths",
  "me_gaps", "me_plan", "me_path",
]);

export class PlanLockedError extends Error {
  status = 402;
  constructor() {
    super(tx("This is part of the full report. Upgrade to Enterprise to unlock it."));
    this.name = "PlanLockedError";
  }
}

/** The signed-in organisation's plan. Anything not explicitly "trial" is full access. */
export async function currentPlan(): Promise<Plan> {
  const ctx = await currentTenant();
  if (ctx.tenantId.startsWith("schema:")) return "enterprise"; // scripts (TENANT_SCHEMA)
  const t = await tenantInfo(ctx.tenantId);
  return t?.plan === "trial" ? "trial" : "enterprise";
}

/** Throw 402 in API routes that serve the full report when the organisation is on the Free trial. */
export async function assertFullPlan(): Promise<void> {
  if ((await currentPlan()) === "trial") throw new PlanLockedError();
}

export interface PlanInfo { plan: Plan; upgradeRequestedAt: string | null }

/** Plan + pending upgrade request for the signed-in organisation (uncached, for screens). */
export async function planInfo(): Promise<PlanInfo> {
  const ctx = await currentTenant();
  if (ctx.tenantId.startsWith("schema:")) return { plan: "enterprise", upgradeRequestedAt: null };
  const t = await platformDb().tenant.findUnique({ where: { id: ctx.tenantId }, select: { plan: true, upgradeRequestedAt: true } });
  return { plan: t?.plan === "trial" ? "trial" : "enterprise", upgradeRequestedAt: t?.upgradeRequestedAt?.toISOString() ?? null };
}

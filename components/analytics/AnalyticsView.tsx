import { prisma } from "@/lib/db/prisma";
import { getActiveOrg } from "@/lib/org";
import { requireUser } from "@/lib/auth/session";
import { can } from "@/lib/auth/rbac";
import { computeEmployeeGaps, domainGaps, getGapAnchor } from "@/lib/analysis/gaps";
import { cycleHeadline } from "@/lib/analysis/dashboard";
import { getProgrammes } from "@/lib/analysis/tni";
import { getOrgSettings } from "@/lib/settings";
import { PageHeader } from "@/components/PageHeader";
import { getT } from "@/lib/i18n/server";
import { AnalyticsClient, type AnalyticsData, type PeriodData, type PeriodMode } from "@/components/analytics/AnalyticsClient";

// Analytics (BRD v2.1 §7.5) — illustrative cycle-over-cycle. The CURRENT point of every panel is the
// live cycle figure, computed with the same shared calculation as Gap Analysis (computeEmployeeGaps +
// aggregateByItem via cycleHeadline). Only PRIOR points are seeded, deterministically per period, so
// the comparison is stable between visits and clearly labelled as illustrative.

/** Deterministic pseudo-random in [0, 1) from a string seed (FNV-1a + xorshift). */
function seeded(seed: string): number {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) { h ^= seed.charCodeAt(i); h = Math.imul(h, 16777619); }
  h ^= h << 13; h ^= h >>> 17; h ^= h << 5;
  return ((h >>> 0) % 100000) / 100000;
}
const r2 = (n: number) => Math.round(n * 100) / 100;

/** Period labels, oldest first, ending with the current period. */
function periods(mode: PeriodMode, now: Date): string[] {
  const y = now.getFullYear();
  if (mode === "quarterly") {
    const q = Math.floor(now.getMonth() / 3); // 0..3
    return Array.from({ length: 5 }, (_, i) => { const idx = y * 4 + q - (4 - i); return `Q${(idx % 4) + 1} ${Math.floor(idx / 4)}`; });
  }
  if (mode === "halfyearly") {
    const h = now.getMonth() < 6 ? 0 : 1;
    return Array.from({ length: 3 }, (_, i) => { const idx = y * 2 + h - (2 - i); return `H${(idx % 2) + 1} ${Math.floor(idx / 2)}`; });
  }
  return [y - 2, y - 1, y].map(String);
}
const SCALE: Record<PeriodMode, number> = { quarterly: 1, halfyearly: 2, yearly: 4 };

export async function AnalyticsView() {
  const user = await requireUser();
  const org = await getActiveOrg();
  const t = await getT();
  if (!org) return <><PageHeader title={t("Analytics")} subtitle={t("Cycle-over-cycle trends.")} /><div className="emptybox">{t("No cycle.")}</div></>;
  if (!can(user.role, "analytics.view", "V")) return <><PageHeader title={t("Analytics")} subtitle={t("Programme Admin and HR Head view.")} /><div className="emptybox">{t("Your role does not have access to Analytics.")}</div></>;

  const [gaps, anchor, settings, programmes, plan] = await Promise.all([
    computeEmployeeGaps(org.id),
    getGapAnchor(org.id),
    getOrgSettings(org.id),
    getProgrammes(org.id),
    prisma.calendarPlan.findUnique({ where: { organisationId: org.id }, include: { events: true } }),
  ]);
  const head = cycleHeadline(gaps); // the live figure — identical to Gap Analysis
  const doms = domainGaps(gaps);
  const th = settings.analytics;

  // Live delivery: calendar sessions that have ended (not cancelled).
  const today = new Date();
  const delivered = (plan?.events ?? []).filter((e) => e.endDate < today && e.status !== "Cancelled");
  const deliveredProgIds = new Set(delivered.map((e) => e.programmeId ?? e.name));
  const peopleTrained = delivered.reduce((a, e) => a + e.headcount, 0);
  // Programmes tracked for impact: those delivered, else the top TNI programmes (illustrative).
  const deliveredProgs = programmes.filter((p) => deliveredProgIds.has(p.id) || deliveredProgIds.has(p.name));
  const tracked = (deliveredProgs.length ? deliveredProgs : programmes.slice(0, 8)).filter((p) => p.itemKey);
  const itemGap = new Map(head.items.map((i) => [`${i.itemType}:${i.itemKey}`, i]));

  const build = (mode: PeriodMode): PeriodData => {
    const labels = periods(mode, today);
    const s = SCALE[mode];
    const cur = { avgGap: head.avgGap, c1Gaps: head.c1Gaps, perception: head.perceptionPct };
    // Seeded priors drift back from the live figure (gaps were larger before), per period label.
    const trend = labels.map((label, i) => {
      const k = labels.length - 1 - i; // periods before current
      if (k === 0) return { label, ...cur, live: true };
      const rnd = (t: string) => seeded(`${org.id}|${mode}|${label}|${t}`);
      return {
        label, live: false,
        avgGap: r2(cur.avgGap + k * s * 0.06 * (0.6 + 0.8 * rnd("gap"))),
        c1Gaps: cur.c1Gaps + Math.round(k * s * 0.4 * (0.5 + rnd("c1"))),
        perception: Math.min(100, Math.max(0, Math.round(cur.perception + k * s * 1.5 * (rnd("p") - 0.15)))),
      };
    });
    const prior = trend[trend.length - 2];
    const priorLabel = prior.label;
    const factor = mode === "quarterly" ? 0.6 : mode === "halfyearly" ? 0.85 : 1;

    const domains = doms.map((d) => {
      const before = r2(d.gap + (seeded(`${org.id}|${mode}|${priorLabel}|dom|${d.domain}`) * 0.75 - 0.15) * factor);
      return { domain: d.domain, before: Math.max(0, before), now: d.gap, drop: r2(Math.max(0, before) - d.gap) };
    });
    const movers = head.items.map((i) => {
      const before = Math.max(0, r2(i.gap + (seeded(`${org.id}|${mode}|${priorLabel}|item|${i.itemKey}`) * 0.95 - 0.25) * factor));
      const drop = r2(before - i.gap);
      const cls = drop >= th.mover ? "Improved" : drop < 0 ? "Regressed" : "Sticky";
      return { name: i.name, itemType: i.itemType, before, now: i.gap, drop, cls: cls as "Improved" | "Sticky" | "Regressed" };
    });
    const impact = tracked.map((p) => {
      const live = itemGap.get(`${p.itemType}:${p.itemKey}`);
      const after = live?.gap ?? p.gapSeverity;
      const before = r2(after + Math.max(0, seeded(`${org.id}|${mode}|${priorLabel}|prog|${p.id}`) * 1.3 - 0.1) * factor);
      const drop = r2(before - after);
      const cls = drop >= th.gapClosed ? "Gap closed" : drop >= th.improved ? "Improved" : "No change";
      return { name: p.name, item: live?.name ?? p.name, itemType: p.itemType, before, after, drop, cls: cls as "Gap closed" | "Improved" | "No change" };
    });
    return {
      labels, trend, priorLabel,
      kpis: {
        avgGap: { now: cur.avgGap, prior: prior.avgGap }, c1Gaps: { now: cur.c1Gaps, prior: prior.c1Gaps }, perception: { now: cur.perception, prior: prior.perception },
        peopleTrained, programmesDelivered: deliveredProgs.length,
        gapsClosed: impact.filter((x) => x.cls === "Gap closed").length, gapsTracked: impact.length,
        skillsAddressed: new Set(tracked.filter((p) => p.itemType === "skill").map((p) => p.itemKey)).size,
        compsAddressed: new Set(tracked.filter((p) => p.itemType === "competency").map((p) => p.itemKey)).size,
      },
      domains, movers, impact,
    };
  };

  const data: AnalyticsData = {
    anchor, thresholds: th, illustrativeImpact: deliveredProgs.length === 0,
    modes: { quarterly: build("quarterly"), halfyearly: build("halfyearly"), yearly: build("yearly") },
  };
  return (
    <>
      <PageHeader title={t("Analytics")} subtitle={t("An illustrative cycle-over-cycle comparison. This is a single-cycle engine: the current period is always the live cycle figure, and only the prior periods are a seeded, clearly labelled baseline — not multi-cycle predictive intelligence.")} />
      <AnalyticsClient data={data} />
    </>
  );
}

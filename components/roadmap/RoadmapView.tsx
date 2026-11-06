import Link from "next/link";
import { prisma } from "@/lib/db/prisma";
import { getActiveOrg } from "@/lib/org";
import { requireUser } from "@/lib/auth/session";
import { can } from "@/lib/auth/rbac";
import { computeRoadmap, computeBudget, loadRoadmapPlan, PHASING_SPLIT, roadmapVersionLabel } from "@/lib/analysis/roadmap";
import { CURRENCIES } from "@/lib/constants";
import { PageHeader } from "@/components/PageHeader";
import { RoadmapClient, type RoadmapData } from "@/components/roadmap/RoadmapClient";
import { isHrAuthority } from "@/lib/auth/rbac";

export async function RoadmapView() {
  const user = await requireUser();
  const org = await getActiveOrg();
  if (!org) return <><PageHeader title="Roadmap" subtitle="12-month sequenced plan." /><div className="emptybox">No cycle.</div></>;

  const [{ plan, status, defaults }, rm] = await Promise.all([loadRoadmapPlan(org.id), computeRoadmap(org.id)]);

  // Only programmes the TNI has handed over (TNI "Send to roadmap") are sequenced.
  if (!rm.sentFromTni) {
    return (
      <>
        <PageHeader title="Roadmap" subtitle="Twelve-month sequenced plan of the TNI programmes, constrained by real dates, then approved & locked." />
        <div className="emptybox">
          <div style={{ fontWeight: 600, color: "var(--ink)" }}>The TNI has not been sent to the roadmap yet</div>
          <div>Review the programmes on the TNI screen, then use <b>Send to roadmap</b> to hand the ranked programme set over for sequencing.</div>
          <Link className="btn" href="/tni" style={{ marginTop: 10 }}>Go to TNI ›</Link>
        </div>
      </>
    );
  }

  const canBudget = can(user.role, "budget.edit", "E"); // Programme Admin + HR Head only (§11)
  const [cal, netNew, budget] = await Promise.all([
    prisma.calendarPlan.findUnique({ where: { organisationId: org.id }, select: { status: true } }),
    prisma.theme.count({ where: { organisationId: org.id, surveyRelation: "Extends" } }),
    canBudget ? computeBudget(org.id, rm) : Promise.resolve(null),
  ]);

  const cur = CURRENCIES[org.currency] || CURRENCIES.INR;
  const all = [...rm.quarters.flatMap((q) => q.progs), ...rm.unplaced];
  const costOf = new Map((budget?.lines ?? []).map((l) => [l.id, l.cost]));
  const split = PHASING_SPLIT[rm.constraints.phasing];
  const item = (p: (typeof all)[number]) => ({ id: p.id, name: p.name, headcount: p.headcount, criticality: p.criticality, priority: p.priority, interventionType: p.interventionType, moved: p.moved, cost: costOf.get(p.id) ?? null });

  const data: RoadmapData = {
    cycle: org.cycleName ?? "",
    currency: { symbol: cur.symbol, locale: cur.locale },
    state: status,
    version: roadmapVersionLabel(plan?.version ?? 1),
    lockedByName: plan?.lockedByName ?? null,
    lockedAt: plan?.lockedAt ? plan.lockedAt.toISOString().slice(0, 10) : null,
    lastUnlockReason: status !== "locked" ? plan?.unlockReason ?? null : null,
    sentToCalendar: !!plan?.sentToCalendarAt,
    calendarLocked: cal?.status === "locked",
    moved: rm.moved,
    netNew,
    constraints: rm.constraints,
    defaults,
    canEdit: can(user.role, "roadmap.create", "E"),
    isHr: isHrAuthority(user.role),
    canBudget,
    quarters: rm.quarters.map((q, i) => ({
      key: q.key, label: q.label, start: q.start, end: q.end, blocked: q.blocked, reason: q.reason,
      items: q.progs.map(item),
      release: budget ? Math.round(budget.pot * split[i]) : null,
    })),
    unplaced: rm.unplaced.map(item),
    maxPriority: Math.max(...all.map((p) => p.priority), 0),
    budget: budget && {
      rates: budget.rates, pot: budget.pot, potMin: budget.potMin, potMax: budget.potMax, population: budget.population,
      lines: budget.lines, orgWide: budget.orgWide, programmeTotal: budget.programmeTotal, allocated: budget.allocated, remaining: budget.remaining,
      byIntervention: budget.byIntervention, byDepartment: budget.byDepartment,
    },
  };
  return <RoadmapClient data={data} />;
}

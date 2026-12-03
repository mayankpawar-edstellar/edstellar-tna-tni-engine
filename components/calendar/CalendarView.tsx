import { prisma } from "@/lib/db/prisma";
import { getActiveOrg } from "@/lib/org";
import { requireUser } from "@/lib/auth/session";
import { can, permission } from "@/lib/auth/rbac";
import { resolveEmployeeContext } from "@/lib/auth/scope";
import { computeRoadmap, loadRoadmapPlan, isoDay } from "@/lib/analysis/roadmap";
import { DEFAULT_FACILITATOR, DEFAULT_LOCATION, VIRTUAL_LOCATION, EXTERNAL_FACILITATOR } from "@/lib/analysis/calendar";
import { PageHeader } from "@/components/PageHeader";
import { getT } from "@/lib/i18n/server";
import { CalendarClient, type CalendarData } from "@/components/calendar/CalendarClient";

export async function CalendarView() {
  const user = await requireUser();
  const org = await getActiveOrg();
  const t = await getT();
  if (!org) return <><PageHeader title={t("Training Calendar")} subtitle={t("Draft, constrained, then locked.")} /><div className="emptybox">{t("No cycle.")}</div></>;

  const [plan, rmPlan, rm] = await Promise.all([
    prisma.calendarPlan.findUnique({ where: { organisationId: org.id }, include: { events: { orderBy: [{ startDate: "asc" }, { cohortIndex: "asc" }] } } }),
    loadRoadmapPlan(org.id),
    computeRoadmap(org.id),
  ]);
  const events = plan?.events ?? [];
  const progIds = [...new Set(events.map((e) => e.programmeId).filter((x): x is string => !!x))];
  const [progs, usedFac, fgFac, sites] = await Promise.all([
    prisma.tniProgramme.findMany({ where: { id: { in: progIds } }, select: { id: true, headcount: true } }),
    prisma.calendarEvent.findMany({ where: { organisationId: org.id, facilitator: { not: null } }, select: { facilitator: true }, distinct: ["facilitator"] }),
    prisma.focusGroup.findMany({ where: { organisationId: org.id }, select: { facilitatorName: true, coFacilitatorName: true } }),
    prisma.employee.findMany({ where: { organisationId: org.id, active: true, location: { not: null } }, select: { location: true }, distinct: ["location"] }),
  ]);
  const roster = [...new Set([
    ...usedFac.map((f) => f.facilitator as string),
    ...fgFac.flatMap((f) => [f.facilitatorName, f.coFacilitatorName]).filter((x): x is string => !!x && !!x.trim()),
  ])].filter((x) => x !== DEFAULT_FACILITATOR && x !== EXTERNAL_FACILITATOR).sort();
  const locations = [...new Set(sites.map((s) => (s.location as string).trim()).filter(Boolean))].filter((x) => x !== DEFAULT_LOCATION && x !== VIRTUAL_LOCATION).sort();

  const scopeD = permission(user.role, "calendar.modify").scope === "D";
  const myDept = scopeD ? (await resolveEmployeeContext(user)).department ?? null : null;
  const cycleStart = rm.constraints.cycleStart;

  const data: CalendarData = {
    hasPlan: !!plan && events.length > 0,
    roadmapLocked: rmPlan.status === "locked",
    roadmapUnderRevision: rmPlan.status !== "locked" && !!rmPlan.plan?.unlockReason && events.length > 0,
    status: (plan?.status as "draft" | "locked") ?? "draft",
    version: plan?.version ?? "v1.0",
    constraintsDone: plan?.constraintsDone ?? false,
    lockedByName: plan?.lockedByName ?? null,
    lockedAt: plan?.lockedAt ? isoDay(plan.lockedAt) : null,
    lastUnlockReason: plan?.status !== "locked" ? plan?.unlockReason ?? null : null,
    lmsTarget: plan?.lmsTarget ?? null,
    lmsSyncedAt: plan?.lmsSyncedAt ? isoDay(plan.lmsSyncedAt) : null,
    blackouts: rm.blackouts.length ? rm.blackouts : plan?.blackoutsJson ? JSON.parse(plan.blackoutsJson) : [],
    trainerFrom: rm.constraints.trainerFrom,
    quarters: rm.quarters.map((q) => ({ key: q.key, start: q.start, end: q.end, blocked: q.blocked, reason: q.reason })),
    cycleStart,
    loadThreshold: rmPlan.settings.calendar.loadThreshold,
    capacityDays: rmPlan.settings.capacityDays,
    canModify: can(user.role, "calendar.modify", "E"),
    myDept,
    canAdmin: can(user.role, "calendar.modify", "A"),
    canLock: can(user.role, "calendar.lock", "A"),
    roster: [DEFAULT_FACILITATOR, ...roster, EXTERNAL_FACILITATOR],
    locations: [DEFAULT_LOCATION, ...locations, VIRTUAL_LOCATION],
    programmeHeadcount: Object.fromEntries(progs.map((p) => [p.id, p.headcount])),
    events: events.map((e) => ({
      id: e.id, programmeId: e.programmeId, name: e.name, cohort: e.cohort, cohortIndex: e.cohortIndex, quarter: e.quarter,
      intervention: e.intervention, department: e.department, headcount: e.headcount, deliveryMode: e.deliveryMode,
      start: isoDay(e.startDate), end: isoDay(e.endDate), facilitator: e.facilitator, location: e.location,
      criticality: e.criticality, priority: e.priority, status: e.status,
    })),
  };

  return <CalendarClient data={data} />;
}

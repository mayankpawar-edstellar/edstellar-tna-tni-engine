import { prisma } from "@/lib/db/prisma";
import { getActiveOrg } from "@/lib/org";
import { requireUser } from "@/lib/auth/session";
import { can } from "@/lib/auth/rbac";
import { PageHeader } from "@/components/PageHeader";
import { CalendarClient, type CalendarData } from "@/components/calendar/CalendarClient";

export async function CalendarView() {
  const user = await requireUser();
  const org = await getActiveOrg();
  if (!org) return <><PageHeader title="Training Calendar" subtitle="Draft, constrained, then locked." /><div className="emptybox">No cycle.</div></>;

  const programmeCount = await prisma.tniProgramme.count({ where: { organisationId: org.id } });
  const plan = await prisma.calendarPlan.findUnique({ where: { organisationId: org.id }, include: { events: { orderBy: { startDate: "asc" } } } });

  const canModify = can(user.role, "calendar.modify", "F");
  const cycleStart = org.cycleStart ?? new Date(new Date().getFullYear() + 1, 0, 6);

  const data: CalendarData = {
    hasPlan: !!plan && plan.events.length > 0,
    programmeCount,
    status: (plan?.status as "draft" | "locked") ?? "draft",
    version: plan?.version ?? "v1.0",
    constraintsDone: plan?.constraintsDone ?? false,
    lockedByName: plan?.lockedByName ?? null,
    lockedAt: plan?.lockedAt ? plan.lockedAt.toISOString().slice(0, 10) : null,
    blackouts: plan?.blackoutsJson ? JSON.parse(plan.blackoutsJson) : [],
    cycleStartMonth: cycleStart.getFullYear() * 12 + cycleStart.getMonth(),
    canModify,
    canLock: can(user.role, "calendar.lock", "A"),
    events: (plan?.events ?? []).map((e) => ({
      id: e.id, name: e.name, cohort: e.cohort, department: e.department, headcount: e.headcount,
      deliveryMode: e.deliveryMode, start: e.startDate.toISOString(), end: e.endDate.toISOString(),
      facilitator: e.facilitator, location: e.location, criticality: e.criticality, status: e.status,
    })),
  };

  return <CalendarClient data={data} />;
}

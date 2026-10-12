import { prisma } from "@/lib/db/prisma";
import { getActiveOrg } from "@/lib/org";
import { requireUser } from "@/lib/auth/session";
import { can } from "@/lib/auth/rbac";
import { computeRoadmap } from "@/lib/analysis/roadmap";
import { CURRENCIES } from "@/lib/constants";
import { PageHeader } from "@/components/PageHeader";
import { RoadmapClient, type RoadmapData } from "@/components/roadmap/RoadmapClient";

export async function RoadmapView() {
  const user = await requireUser();
  const org = await getActiveOrg();
  if (!org) return <><PageHeader title="Roadmap" subtitle="12-month sequenced plan." /><div className="emptybox">No cycle.</div></>;

  const { quarters, moved } = await computeRoadmap(org.id);
  const all = quarters.flatMap((q) => q.progs);
  if (all.length === 0) {
    return <><PageHeader title="Roadmap" subtitle="Twelve-month sequenced plan of programme demand items, with an optional budgeting layer." /><div className="emptybox"><div style={{ fontWeight: 600, color: "var(--ink)" }}>No programmes to sequence</div><div>Generate programmes in TNI first.</div></div></>;
  }

  const [cal, headcount, netNew] = await Promise.all([
    prisma.calendarPlan.findUnique({ where: { organisationId: org.id }, select: { status: true, constraintsDone: true, lockedByName: true, lockedAt: true, _count: { select: { events: true } } } }),
    prisma.employee.count({ where: { organisationId: org.id, active: true } }),
    prisma.theme.count({ where: { organisationId: org.id, surveyRelation: "Extends" } }),
  ]);
  const state: RoadmapData["state"] = cal?.status === "locked" ? "locked" : cal?.constraintsDone ? "constrained" : "draft";

  const cur = CURRENCIES[org.currency] || CURRENCIES.INR;
  const data: RoadmapData = {
    cycle: org.cycleName ?? "",
    currency: { symbol: cur.symbol, locale: cur.locale },
    state,
    lockedLine: cal?.status === "locked" ? `${cal.lockedByName ?? "HR Head"}${cal.lockedAt ? " · " + cal.lockedAt.toISOString().slice(0, 10) : ""}` : null,
    sentToCalendar: (cal?._count.events ?? 0) > 0,
    moved,
    netNew,
    capacity: Math.max(1, Math.round(headcount * 0.25)),
    canEdit: can(user.role, "roadmap.create", "E"),
    canSend: can(user.role, "calendar.modify", "F"),
    quarters: quarters.map((q) => ({
      key: q.key, label: q.label, blocked: q.blocked,
      items: q.progs.map((p) => ({ id: p.id, name: p.name, headcount: p.headcount, criticality: p.criticality, priority: p.priority, interventionType: p.interventionType, moved: p.moved })),
    })),
    maxPriority: Math.max(...all.map((p) => p.priority), 0),
  };
  return <RoadmapClient data={data} />;
}

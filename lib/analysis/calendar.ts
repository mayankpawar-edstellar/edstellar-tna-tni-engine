// Training-calendar scheduler (BRD §6.11): turns the prioritised roadmap into dated cohort
// sessions (draft), re-flowed around blackout windows. The cycle ends at the locked calendar.
import "server-only";
import { prisma } from "@/lib/db/prisma";
import { computeRoadmap, type Blackout } from "@/lib/analysis/roadmap";

export type { Blackout };

function deliveryFor(intervention: string | null): string {
  if (!intervention) return "ILT";
  if (/coach/i.test(intervention)) return "coaching";
  if (/on-the-job|mentor/i.test(intervention)) return "blended";
  return "ILT";
}
function durationDays(headcount: number): number {
  return Math.min(10, Math.max(2, Math.ceil(headcount / 30) + 2));
}
function inBlackout(d: Date, blackouts: Blackout[]): Blackout | null {
  for (const b of blackouts) {
    const s = new Date(b.start), e = new Date(b.end);
    if (d >= s && d <= e) return b;
  }
  return null;
}

/**
 * (Re)generate the draft calendar from the roadmap and blackout windows. Each programme is dated
 * inside the quarter the roadmap placed it in (auto-sequenced or manually moved), spread across
 * that quarter, and pushed out of any blackout window.
 */
export async function generateDraftCalendar(organisationId: string): Promise<number> {
  const org = await prisma.organisation.findUnique({ where: { id: organisationId } });
  if (!org) return 0;

  const plan = await prisma.calendarPlan.upsert({
    where: { organisationId }, update: {}, create: { organisationId },
  });
  if (plan.status === "locked") return 0; // don't overwrite a locked calendar
  const { quarters, blackouts } = await computeRoadmap(organisationId);

  await prisma.calendarEvent.deleteMany({ where: { calendarPlanId: plan.id } });

  let n = 0;
  for (const q of quarters) {
    const span = Math.max(14, Math.round((q.end.getTime() - q.start.getTime()) / 86_400_000) - 14);
    for (let k = 0; k < q.progs.length; k++) {
      const p = q.progs[k];
      const s = new Date(q.start); s.setDate(s.getDate() + 7 + Math.round((k / Math.max(1, q.progs.length)) * span));
      // Push out of any blackout window.
      let guard = 0;
      while (inBlackout(s, blackouts) && guard < 24) { s.setDate(s.getDate() + 14); guard++; }
      const e = new Date(s); e.setDate(e.getDate() + durationDays(p.headcount));
      await prisma.calendarEvent.create({
        data: {
          organisationId, calendarPlanId: plan.id, programmeId: p.id, name: p.name,
          cohort: p.audience[0] ?? "All", department: p.audience[0] ?? null, headcount: p.headcount,
          deliveryMode: deliveryFor(p.interventionType), startDate: s, endDate: e,
          criticality: p.criticality, priority: p.priority, status: "Scheduled",
        },
      });
      n++;
    }
  }
  return n;
}

// Training-calendar scheduler (BRD §6.11): turns the prioritised roadmap into dated cohort
// sessions (draft), re-flowed around blackout windows. The cycle ends at the locked calendar.
import "server-only";
import { prisma } from "@/lib/db/prisma";
import { getProgrammes } from "@/lib/analysis/tni";

export interface Blackout { start: string; end: string; label: string }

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

/** (Re)generate the draft calendar from the current programmes and blackout windows. */
export async function generateDraftCalendar(organisationId: string): Promise<number> {
  const org = await prisma.organisation.findUnique({ where: { id: organisationId } });
  if (!org) return 0;
  const programmes = await getProgrammes(organisationId);

  const plan = await prisma.calendarPlan.upsert({
    where: { organisationId }, update: {}, create: { organisationId },
  });
  if (plan.status === "locked") return 0; // don't overwrite a locked calendar
  const blackouts: Blackout[] = plan.blackoutsJson ? JSON.parse(plan.blackoutsJson) : [];

  // Cycle window: use setup dates, else a 12-month span from next Jan.
  const start = org.cycleStart ?? new Date(new Date().getFullYear() + 1, 0, 6);
  const totalDays = 330; // ~11 months of schedulable span

  await prisma.calendarEvent.deleteMany({ where: { calendarPlanId: plan.id } });

  const sorted = [...programmes].sort((a, b) => b.priority - a.priority);
  for (let i = 0; i < sorted.length; i++) {
    const p = sorted[i];
    // Spread starts across the window by rank.
    const offset = Math.round((i / Math.max(1, sorted.length)) * totalDays) + 7;
    const s = new Date(start); s.setDate(s.getDate() + offset);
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
  }
  return sorted.length;
}

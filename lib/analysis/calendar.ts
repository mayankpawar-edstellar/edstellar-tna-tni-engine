// Training-calendar scheduler (BRD v2.1 §6.11): turns the locked roadmap into dated cohort sessions.
// Rules (all parameters from OrgSettings.calendar):
//  • each programme is placed inside its roadmap quarter (CalendarEvent.quarter), never a blocked one;
//  • programme starts are staggered within the quarter;
//  • programme duration by headcount: ≥ largeFrom → weeksLarge, ≥ mediumFrom → weeksMedium, else weeksSmall;
//  • the audience is split into cohorts (one per audience segment, capped to what fits the quarter);
//    cohorts start cohortStaggerDays apart and each lasts duration ÷ cohorts rounded UP to whole weeks;
//  • cohort headcounts reconcile to the programme total.
import "server-only";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db/prisma";
import { computeRoadmap, addDays, daysBetween, parseDay, type Blackout, type RoadmapQuarter } from "@/lib/analysis/roadmap";
import { getOrgSettings } from "@/lib/settings";
import { DEFAULT_SETTINGS, type OrgSettings } from "@/lib/rules";
import { translate, tx, type TFn } from "@/lib/i18n/config";

export type { Blackout };
export const DEFAULT_FACILITATOR = tx("To be assigned");
export const DEFAULT_LOCATION = tx("Site TBC");
export const VIRTUAL_LOCATION = tx("Virtual delivery");
export const EXTERNAL_FACILITATOR = tx("External facilitator");

function deliveryFor(intervention: string | null): string {
  if (!intervention) return "ILT";
  if (/coach/i.test(intervention)) return "coaching";
  if (/on-the-job|mentor/i.test(intervention)) return "blended";
  if (/self-paced|e-learning/i.test(intervention)) return "e-learning";
  return "ILT";
}

/** Default programme duration in weeks by headcount. */
export function programmeWeeks(headcount: number, c: OrgSettings["calendar"] = DEFAULT_SETTINGS.calendar): number {
  if (headcount >= c.largeFrom) return c.weeksLarge;
  if (headcount >= c.mediumFrom) return c.weeksMedium;
  return c.weeksSmall;
}

export interface PlannedSession { cohort: string; cohortIndex: number; headcount: number; start: string; end: string }

/** Split a headcount into n parts that sum to the total (remainder to the first cohorts). */
function splitHeadcount(total: number, n: number): number[] {
  const base = Math.floor(total / n), rem = total - base * n;
  return Array.from({ length: n }, (_, i) => base + (i < rem ? 1 : 0));
}

/**
 * Pure scheduling of one programme inside its quarter. `offset` = days from the quarter start
 * where this programme's first cohort begins (staggering between programmes is done by the caller).
 */
export function planProgramme(p: { headcount: number; audience: string[] }, q: { start: string; end: string }, offset: number, c: OrgSettings["calendar"]): PlannedSession[] {
  const qDays = daysBetween(q.start, q.end) + 1;
  const weeks = programmeWeeks(p.headcount, c);
  const segments = p.audience.filter(Boolean).length ? [...new Set(p.audience.filter(Boolean))] : ["All"];
  // Cap the number of cohorts so the last one still ends inside the quarter.
  let n = Math.max(1, Math.min(segments.length, Math.max(1, p.headcount)));
  const cohortDays = (k: number) => Math.ceil(weeks / k) * 7;
  while (n > 1 && (n - 1) * c.cohortStaggerDays + cohortDays(n) > qDays) n--;
  // Group segments into n cohorts (round-robin) so every audience segment is covered.
  const groups: string[][] = Array.from({ length: n }, () => []);
  segments.forEach((s, i) => groups[i % n].push(s));
  const sizes = splitHeadcount(Math.max(0, p.headcount), n);
  const span = (n - 1) * c.cohortStaggerDays + cohortDays(n);
  const first = Math.max(0, Math.min(offset, qDays - span));
  return groups.map((g, i) => {
    const start = addDays(q.start, first + i * c.cohortStaggerDays);
    let end = addDays(start, cohortDays(n) - 1);
    if (end > q.end) end = q.end; // never spill out of the quarter
    return { cohort: g.join(" + "), cohortIndex: i + 1, headcount: sizes[i], start, end };
  });
}

/** Staggered start offsets for k programmes in a quarter of qDays (first at day 0). */
export function staggerOffsets(count: number, qDays: number): number[] {
  return Array.from({ length: count }, (_, k) => Math.round((k * qDays) / Math.max(1, count)));
}

/** Is a session window valid for its quarter (inside it, outside every blackout)? Returns a message or null. */
export function validateWindow(start: string, end: string, quarter: Pick<RoadmapQuarter, "key" | "start" | "end" | "blocked"> | undefined, blackouts: Blackout[], t: TFn = (en, v) => translate({}, en, v)): string | null {
  if (end < start) return t("The end date must be on or after the start date.");
  if (!quarter) return null;
  if (quarter.blocked) return t("{quarter} is blocked on the roadmap — sessions cannot be scheduled in it.", { quarter: quarter.key });
  if (start < quarter.start || end > quarter.end) return t("Sessions of this programme must stay inside its roadmap quarter ({quarter}: {start} to {end}).", { quarter: quarter.key, start: quarter.start, end: quarter.end });
  const hit = blackouts.find((b) => b.start <= end && b.end >= start);
  if (hit) return t("These dates overlap the blackout window \"{label}\" ({start} to {end}). Choose dates outside it.", { label: hit.label, start: hit.start, end: hit.end });
  return null;
}

/**
 * (Re)generate the draft calendar from the (locked) roadmap. Returns the number of sessions.
 * Does nothing to a locked calendar. Blackouts are copied onto the plan for display/export.
 */
export async function generateDraftCalendar(organisationId: string): Promise<number> {
  const settings = await getOrgSettings(organisationId);
  const c = settings.calendar;
  const { quarters, blackouts } = await computeRoadmap(organisationId);
  const existing = await prisma.calendarPlan.findUnique({ where: { organisationId } });
  if (existing?.status === "locked") return 0; // don't overwrite a locked calendar
  const plan = existing
    ? await prisma.calendarPlan.update({ where: { organisationId }, data: { blackoutsJson: JSON.stringify(blackouts), constraintsDone: true } })
    : await prisma.calendarPlan.create({ data: { organisationId, blackoutsJson: JSON.stringify(blackouts), constraintsDone: true } });

  // Keep facilitator/location choices made on a previous draft for the same programme + cohort.
  const prev = await prisma.calendarEvent.findMany({ where: { calendarPlanId: plan.id }, select: { programmeId: true, cohortIndex: true, facilitator: true, location: true } });
  const keep = new Map(prev.map((e) => [`${e.programmeId}:${e.cohortIndex}`, e]));
  await prisma.calendarEvent.deleteMany({ where: { calendarPlanId: plan.id } });

  const rows: Prisma.CalendarEventCreateManyInput[] = [];
  for (const q of quarters) {
    if (q.blocked || !q.progs.length) continue;
    const qDays = daysBetween(q.start, q.end) + 1;
    const offsets = staggerOffsets(q.progs.length, qDays);
    q.progs.forEach((p, k) => {
      for (const s of planProgramme(p, q, offsets[k], c)) {
        const k2 = keep.get(`${p.id}:${s.cohortIndex}`);
        rows.push({
          organisationId, calendarPlanId: plan.id, programmeId: p.id, name: p.name,
          cohort: s.cohort, cohortIndex: s.cohortIndex, quarter: q.key, intervention: p.interventionType,
          department: s.cohort === "All" ? null : s.cohort, headcount: s.headcount,
          deliveryMode: deliveryFor(p.interventionType), startDate: parseDay(s.start), endDate: parseDay(s.end),
          facilitator: k2?.facilitator || DEFAULT_FACILITATOR, location: k2?.location || DEFAULT_LOCATION,
          criticality: p.criticality, priority: p.priority, status: "Scheduled",
        });
      }
    });
  }
  if (rows.length) await prisma.calendarEvent.createMany({ data: rows });
  return rows.length;
}

// Roadmap sequencer (BRD §6.10, prototype v2.0): the TNI programmes placed into the cycle's four
// quarters. Manually-moved programmes (TniProgramme.quarterOverride) go to their chosen quarter
// unless a blackout blocks it; the rest are auto-sequenced by priority round-robin across the open
// quarters with a soft 2-per-quarter cap. The training calendar dates sessions inside these quarters.
import "server-only";
import { prisma } from "@/lib/db/prisma";
import { getProgrammes } from "@/lib/analysis/tni";

export interface Blackout { start: string; end: string; label: string }
export type RoadmapProgramme = Awaited<ReturnType<typeof getProgrammes>>[number] & { moved: boolean };
export interface RoadmapQuarter {
  key: string; // Q1..Q4
  label: string; // "Q1 · Jan–Mar 2027"
  start: Date;
  end: Date;
  blocked: boolean;
  progs: RoadmapProgramme[];
}

export const QUARTER_KEYS = ["Q1", "Q2", "Q3", "Q4"] as const;
const SOFT_CAP = 2;

export function cycleWindow(org: { cycleStart: Date | null; cycleEnd: Date | null }): { start: Date; end: Date } {
  const start = org.cycleStart ?? new Date(new Date().getFullYear() + 1, 0, 1);
  const end = org.cycleEnd ?? new Date(start.getFullYear() + 1, start.getMonth(), 0);
  return { start, end };
}

export function cycleQuarters(start: Date, end: Date, blackouts: Blackout[]): Omit<RoadmapQuarter, "progs">[] {
  const months = Math.max(4, (end.getFullYear() - start.getFullYear()) * 12 + (end.getMonth() - start.getMonth()) + 1);
  const per = months / 4;
  const fmt = (d: Date) => d.toLocaleDateString("en-GB", { month: "short" });
  return QUARTER_KEYS.map((key, i) => {
    const qs = new Date(start.getFullYear(), start.getMonth() + Math.round(per * i), 1);
    const qe = new Date(start.getFullYear(), start.getMonth() + Math.round(per * (i + 1)), 0);
    const blocked = blackouts.filter((b) => b.start && b.end).some((b) => new Date(b.start) <= qe && new Date(b.end) >= qs);
    return { key, label: `${key} · ${fmt(qs)}–${fmt(qe)} ${qe.getFullYear()}`, start: qs, end: qe, blocked };
  });
}

export async function computeRoadmap(organisationId: string): Promise<{ quarters: RoadmapQuarter[]; moved: number; blackouts: Blackout[] }> {
  const [org, programmes, overrides, plan] = await Promise.all([
    prisma.organisation.findUnique({ where: { id: organisationId }, select: { cycleStart: true, cycleEnd: true } }),
    getProgrammes(organisationId),
    prisma.tniProgramme.findMany({ where: { organisationId }, select: { id: true, quarterOverride: true } }),
    prisma.calendarPlan.findUnique({ where: { organisationId }, select: { blackoutsJson: true } }),
  ]);
  const blackouts: Blackout[] = plan?.blackoutsJson ? JSON.parse(plan.blackoutsJson) : [];
  const { start, end } = cycleWindow(org ?? { cycleStart: null, cycleEnd: null });
  const quarters: RoadmapQuarter[] = cycleQuarters(start, end, blackouts).map((q) => ({ ...q, progs: [] }));
  const byKey = new Map(quarters.map((q) => [q.key, q]));
  const open = quarters.filter((q) => !q.blocked);
  const ov = new Map(overrides.map((o) => [o.id, o.quarterOverride]));

  const sorted = [...programmes].sort((a, b) => b.priority - a.priority);
  const auto: RoadmapProgramme[] = [];
  let moved = 0;
  // 1) manually-moved programmes go to their chosen quarter (ignored if that quarter is blocked)
  for (const p of sorted) {
    const t = ov.get(p.id);
    const q = t ? byKey.get(t) : undefined;
    if (q && !q.blocked) { q.progs.push({ ...p, moved: true }); moved++; }
    else auto.push({ ...p, moved: false });
  }
  // 2) auto-sequence the rest round-robin across open quarters, respecting the soft cap
  //    (once every open quarter is at the cap, the cap lifts so nothing piles into the last one).
  let qi = 0;
  for (const p of auto) {
    if (!open.length) { quarters[quarters.length - 1].progs.push(p); continue; }
    const cap = Math.max(SOFT_CAP, Math.ceil((auto.length + moved) / open.length));
    let placed = false, tries = 0;
    while (!placed && tries < open.length * 4) {
      const q = open[qi % open.length];
      if (q.progs.length < cap) { q.progs.push(p); placed = true; }
      qi++; tries++;
    }
    if (!placed) open[open.length - 1].progs.push(p);
  }
  return { quarters, moved, blackouts };
}

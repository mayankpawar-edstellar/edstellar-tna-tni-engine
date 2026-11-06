// Theme cohort derivation (BRD v2.1 §6.6, decision 2) — server-only. A theme's affected departments,
// roles and levels are derived from the participants of the groups whose observations raised it
// (observations link to themes through their canonical item). The facilitator may edit the result.
import "server-only";
import { prisma } from "@/lib/db/prisma";
import { DEFAULT_PARTICIPANT_ROLE, sameItem } from "@/lib/fgd/rules";

export interface Cohort { departments: string[]; roles: string[]; levels: string[]; groupIds: string[]; observations: number }

const uniq = (xs: (string | null | undefined)[]) => [...new Set(xs.map((x) => (x ?? "").trim()).filter(Boolean))].sort();

/** Derive the cohort for every item at once (one query set), keyed by the theme's item. */
export async function cohortLoader(organisationId: string) {
  const [observations, participants] = await Promise.all([
    prisma.observation.findMany({ where: { organisationId }, select: { linkedItemName: true, linkedItemType: true, focusGroupId: true } }),
    prisma.fGParticipant.findMany({ where: { OR: [{ organisationId }, { focusGroup: { organisationId } }] }, select: { focusGroupId: true, department: true, role: true, jobLevel: true } }),
  ]);
  return (theme: { linkedItemName: string; linkedItemType: string }): Cohort => {
    const obs = observations.filter((o) => sameItem(o, theme));
    const groupIds = uniq(obs.map((o) => o.focusGroupId));
    const people = participants.filter((p) => p.focusGroupId && groupIds.includes(p.focusGroupId));
    return {
      departments: uniq(people.map((p) => p.department)),
      roles: uniq(people.map((p) => p.role).filter((r) => r !== DEFAULT_PARTICIPANT_ROLE)),
      levels: uniq(people.map((p) => p.jobLevel)),
      groupIds, observations: obs.length,
    };
  };
}

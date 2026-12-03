import { prisma } from "@/lib/db/prisma";
import { getActiveOrg } from "@/lib/org";
import { requireUser, portalFor } from "@/lib/auth/session";
import { can } from "@/lib/auth/rbac";
import { computeEmployeeGaps, priorityScore } from "@/lib/analysis/gaps";
import { getProgrammes } from "@/lib/analysis/tni";
import { getOrgSettings } from "@/lib/settings";
import { PageHeader } from "@/components/PageHeader";
import { IdpClient, type IdpData } from "@/components/idp/IdpClient";
import { buildIndividualPlans, redactPlan } from "@/components/idp/planData";
import { getT } from "@/lib/i18n/server";
import { tx } from "@/lib/i18n/config";

const round1 = (n: number) => Math.round(n * 10) / 10;

/**
 * Development plans (BRD §6.10, v2.1). One source of truth, three altitudes.
 * - fixedEmployeeId: employee portal — their own plan only, no other levels.
 * - scopeIds: manager / department-head portals — individual plans for their scope only.
 * - restricted: hide the anchored current level / exact gap (§11.4). Defaults to "own plan and the
 *   manager rating is not visible".
 * Line status is updated by the manager for their team (idp.edit E); Department Heads view only.
 */
export async function IdpView({ fixedEmployeeId, scopeIds, title, restricted, initialEmployeeId }: { fixedEmployeeId?: string; scopeIds?: string[]; title?: string; restricted?: boolean; initialEmployeeId?: string } = {}) {
  const user = await requireUser();
  const t = await getT();
  const org = await getActiveOrg();
  const heading = title ?? t("Development Plans");
  if (!org) return <><PageHeader title={heading} subtitle={t("IDPs at three levels.")} /><div className="emptybox">{t("No cycle.")}</div></>;

  const settings = await getOrgSettings(org.id);
  const allGaps = (await computeEmployeeGaps(org.id)).filter((g) => g.gap > 0);
  let gaps = allGaps;
  if (fixedEmployeeId) gaps = gaps.filter((g) => g.employeeId === fixedEmployeeId);
  else if (scopeIds) gaps = gaps.filter((g) => scopeIds.includes(g.employeeId));
  if (gaps.length === 0) {
    return <><PageHeader title={heading} subtitle={t("Individual plans roll up to department, then to the organisation.")} /><div className="emptybox"><div style={{ fontWeight: 600, color: "var(--ink)" }}>{t("No plans yet")}</div><div>{t("Plans generate from the gap analysis once the survey has ratings.")}</div></div></>;
  }

  const ownView = !!user.employeeId && fixedEmployeeId === user.employeeId;
  const hide = restricted ?? (ownView && !settings.managerRatingVisible);
  const orgLevels = !fixedEmployeeId && !scopeIds;

  const empIds = [...new Set(gaps.map((g) => g.employeeId))];
  const [plans, paths, programmes, orgRow] = await Promise.all([
    buildIndividualPlans(org.id, gaps, settings),
    prisma.learningPath.findMany({ where: { organisationId: org.id, employeeId: { in: empIds } }, include: { steps: { orderBy: { order: "asc" } } } }),
    orgLevels ? getProgrammes(org.id) : Promise.resolve([]),
    prisma.organisation.findUnique({ where: { id: org.id }, select: { idpFinalisedAt: true, tniSentToRoadmapAt: true } }),
  ]);
  const pathBy = new Map(paths.map((p) => [p.employeeId, p.steps]));

  const individuals: IdpData["individuals"] = plans.map((p0) => {
    const p = hide ? redactPlan(p0) : p0;
    const saved = pathBy.get(p.id);
    const path = saved && saved.length
      ? saved.map((s) => ({ name: s.itemName, kind: (s.kind === "competency" ? "competency" : "skill") as "skill" | "competency", current: hide ? -1 : s.currentLevel, required: s.targetLevel, mode: s.intervention, quarter: s.quarter ?? "", prerequisiteOrder: s.prerequisiteOrder }))
      : p.active.slice(0, settings.pathTopGaps).map((n) => ({ name: n.name, kind: n.itemType, current: n.current, required: n.required, mode: n.action, quarter: n.quarter, prerequisiteOrder: null as number | null }));
    return { ...p, path, pathSaved: !!(saved && saved.length) };
  });

  // Department level: one row per shared need — people with the gap, average gap, aggregate priority
  // (gap × criticality weight × headcount) and criticality, sorted by priority.
  const departments: IdpData["departments"] = [];
  if (orgLevels) {
    const byDept = new Map<string, typeof allGaps>();
    allGaps.forEach((g) => byDept.set(g.department, [...(byDept.get(g.department) || []), g]));
    for (const [dept, gs] of byDept) {
      const items = new Map<string, typeof gs>();
      gs.forEach((g) => { const k = `${g.itemType}:${g.itemKey}`; items.set(k, [...(items.get(k) || []), g]); });
      const needs = [...items.values()].map((xs) => {
        const avgGap = round1(xs.reduce((a, x) => a + x.gap, 0) / xs.length);
        return { name: xs[0].name, kind: xs[0].itemType, people: xs.length, avgGap, priority: round1(priorityScore(avgGap, xs[0].criticality, xs.length)), criticality: xs[0].criticality, criticalityDefaulted: xs.some((x) => x.criticalityDefaulted) };
      }).sort((a, b) => b.priority - a.priority);
      departments.push({ dept, headcount: new Set(gs.map((g) => g.employeeId)).size, needs });
    }
    departments.sort((a, b) => a.dept.localeCompare(b.dept));
  }

  const portal = portalFor(user);
  const data: IdpData = {
    orgName: org.name,
    portal,
    fixedEmployeeId: fixedEmployeeId ?? null,
    // ?emp= preselects a person, but only one already in the viewer's scoped list.
    initialEmployeeId: initialEmployeeId && individuals.some((i) => i.id === initialEmployeeId) ? initialEmployeeId : null,
    viewerEmployeeId: user.employeeId ?? null,
    levels: orgLevels ? [tx("Individual"), tx("Department"), tx("Organisation")] : [tx("Individual")],
    title: heading,
    cap: settings.idpActiveCap,
    restricted: hide,
    canEditStatus: can(user.role, "idp.edit", "E") && !ownView,
    canProposeStatus: ownView && settings.employeeIdpStatus === "propose",
    individuals,
    departments,
    // Step controls (admin pipeline screen only): mark complete / create everyone's plans and continue.
    step: orgLevels && can(user.role, "tni.generate", "A")
      ? { finalisedAt: orgRow?.idpFinalisedAt?.toISOString() ?? null, tniSent: !!orgRow?.tniSentToRoadmapAt, people: individuals.length }
      : null,
    organisation: { total: new Set(allGaps.map((g) => g.employeeId)).size, programmes: programmes.map((p) => ({ rank: p.rank, name: p.name, domain: p.domain, headcount: p.headcount, priority: p.priority, criticality: p.criticality, criticalityDefaulted: p.criticalityDefaulted })) },
  };
  return <IdpClient data={data} />;
}

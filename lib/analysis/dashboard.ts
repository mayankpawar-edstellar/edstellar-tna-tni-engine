// Cycle Dashboard (BRD v2.1 §7.6) + the one shared cycle headline used by the dashboard, Analytics
// (§7.5) and the TNA report (§8.1). Every figure is derived from live cycle data — never hard-coded.
// The headline is computed from computeEmployeeGaps + aggregateByItem, i.e. exactly the records and
// item aggregation Gap Analysis shows, so the three surfaces always agree.
import "server-only";
import { prisma } from "@/lib/db/prisma";
import { computeEmployeeGaps, aggregateByItem, domainGaps, roleItemMatrix, priorityBand, levelLabels, getGapAnchor, type EmployeeGap, type ItemGap } from "@/lib/analysis/gaps";
import { getProgrammes } from "@/lib/analysis/tni";
import { computeRoadmap } from "@/lib/analysis/roadmap";
import { computeReportModel } from "@/lib/analysis/report";
import { critOf, perceptionClass, type GapAnchor } from "@/lib/rules";

// --------------------------------------------------------------------------- shared headline
export interface CycleHeadline {
  /** Mean item gap across every rated item (aggregateByItem) — the Gap Analysis item table. */
  avgGap: number;
  /** Critical (C1) items carrying a gap. */
  c1Gaps: number;
  /** Items carrying a gap (N for "gaps closed n of N"). */
  itemsWithGap: number;
  /** Share of paired self + manager records with |Δ| ≥ 0.3 (decision 4), and the class split. */
  perceptionPct: number;
  split: { aligned: number; over: number; under: number };
  paired: number;
  assessed: number;
  items: ItemGap[];
}

/** The single cycle headline calculation (dashboard, analytics and report all call this). */
export function cycleHeadline(gaps: EmployeeGap[]): CycleHeadline {
  const items = aggregateByItem(gaps);
  const avgGap = items.length ? Math.round((items.reduce((a, i) => a + i.gap, 0) / items.length) * 100) / 100 : 0;
  const paired = gaps.filter((g) => g.perception != null);
  const cls = paired.map((g) => perceptionClass(g.perception));
  const over = cls.filter((c) => c === "Over-confident").length;
  const under = cls.filter((c) => c === "Under-confident").length;
  const pct = (n: number) => (paired.length ? Math.round((n / paired.length) * 100) : 0);
  return {
    avgGap,
    c1Gaps: items.filter((i) => i.criticality === "C1" && i.gap > 0).length,
    itemsWithGap: items.filter((i) => i.gap > 0).length,
    perceptionPct: pct(over + under),
    split: { aligned: pct(paired.length - over - under), over: pct(over), under: pct(under) },
    paired: paired.length,
    assessed: new Set(gaps.map((g) => g.employeeId)).size,
    items,
  };
}

// --------------------------------------------------------------------------- dashboard model
export interface DashboardData {
  orgName: string;
  anchor: GapAnchor;
  framework: {
    version: string; locked: boolean;
    roles: number; skills: number; domains: number; competencies: number; c1Skills: number; c1Competencies: number;
    addedCount: number; retiredCount: number;
    c1List: { name: string; domain: string | null; required: number | null }[];
    compsByCrit: { crit: string; items: { name: string; manual: boolean }[] }[];
    added: { kind: "Skill" | "Competency"; name: string; version: string | null; manual: boolean }[];
    retired: { kind: "Skill" | "Competency"; name: string; reason: string | null; by: string | null; at: string | null }[];
  };
  headcount: { total: number; byDept: { k: string; n: number }[]; byLevel: { k: string; n: number }[]; byRole: { k: string; n: number }[] };
  matrix: {
    roles: { title: string; department: string | null; level: string | null }[];
    items: { key: string; name: string; domain: string | null; criticality: string }[];
    required: Record<string, number>; // `${role}|${itemKey}`
    departments: string[]; levels: string[]; // filter options (levels as "<code> · <name>")
    // Gap records per cell: [deptIdx, levelIdx, current, gap, employeeName]
    records: Record<string, [number, number, number, number, string][]>;
  };
  domainGap: { domain: string; gap: number }[];
  compGap: { name: string; gap: number; criticality: string }[];
  highlights: {
    avgGap: number; perceptionPct: number; c1Gaps: number;
    findings: string[]; reportStatus: string; reportVersion: string;
    programmes: { name: string; domain: string | null; headcount: number; band: string; bandCls: string; criticality: string }[];
    programmeCount: number;
    requests: number; demandItems: number;
    roadmap: { key: string; label: string; blocked: boolean; reason: string | null; progs: string[] }[];
    roadmapStatus: string;
    calendar: {
      status: string; scheduled: number; people: number; cohorts: number; blackouts: number;
      next: { name: string; start: string; end: string; cohort: string | null; headcount: number; mode: string }[];
    };
  };
}

const tally = (vals: string[]) => {
  const m = new Map<string, number>();
  vals.forEach((v) => m.set(v, (m.get(v) || 0) + 1));
  return [...m.entries()].map(([k, n]) => ({ k, n })).sort((a, b) => b.n - a.n || a.k.localeCompare(b.k));
};

export async function computeDashboard(organisationId: string): Promise<DashboardData> {
  const [org, anchor, gaps, skills, comps, roles, firstVersion, currentVersion, employees, labelOf] = await Promise.all([
    prisma.organisation.findUniqueOrThrow({ where: { id: organisationId } }),
    getGapAnchor(organisationId),
    computeEmployeeGaps(organisationId),
    prisma.skill.findMany({ where: { organisationId }, include: { domain: true, roleSkills: { select: { requiredLevel: true } } } }),
    prisma.competency.findMany({ where: { organisationId } }),
    prisma.role.findMany({ where: { organisationId }, select: { title: true, department: true, jobLevel: true } }),
    prisma.frameworkVersion.findFirst({ where: { organisationId }, orderBy: { createdAt: "asc" } }),
    prisma.frameworkVersion.findFirst({ where: { organisationId, current: true }, orderBy: { createdAt: "desc" } }),
    prisma.employee.findMany({ where: { organisationId, active: true }, select: { department: true, jobLevel: true, jobRole: true } }),
    levelLabels(organisationId),
  ]);
  const head = cycleHeadline(gaps);

  // ---- framework KPIs + change panel
  const baseline = firstVersion?.version ?? null;
  // "Added this cycle": manually added, or first appeared in a version after the initial build.
  const isAdded = (x: { manuallyAdded: boolean; addedInVersion: string | null }) => x.manuallyAdded || (!!x.addedInVersion && x.addedInVersion !== baseline);
  const liveSkills = skills.filter((s) => !s.retired);
  const liveComps = comps.filter((c) => !c.retired);
  const critSkill = (s: (typeof skills)[number]) => critOf(s.criticality, s.domain?.criticality).crit;
  const c1Skills = liveSkills.filter((s) => critSkill(s) === "C1");
  const reqOf = (s: (typeof skills)[number]) => (s.roleSkills.length ? Math.max(...s.roleSkills.map((r) => r.requiredLevel)) : s.typicalRequired ?? null);
  const added = [
    ...skills.filter((s) => isAdded(s)).map((s) => ({ kind: "Skill" as const, name: s.name, version: s.addedInVersion, manual: s.manuallyAdded })),
    ...comps.filter((c) => isAdded(c)).map((c) => ({ kind: "Competency" as const, name: c.name, version: c.addedInVersion, manual: c.manuallyAdded })),
  ];
  const retired = [
    ...skills.filter((s) => s.retired).map((s) => ({ kind: "Skill" as const, name: s.name, reason: s.retiredReason, by: s.retiredByName, at: s.retiredAt?.toISOString().slice(0, 10) ?? null })),
    ...comps.filter((c) => c.retired).map((c) => ({ kind: "Competency" as const, name: c.name, reason: c.retiredReason, by: c.retiredByName, at: c.retiredAt?.toISOString().slice(0, 10) ?? null })),
  ];
  const compsByCrit = ["C1", "C2", "C3", "C4"].map((crit) => ({
    crit, items: liveComps.filter((c) => (c.criticality || "C2") === crit).map((c) => ({ name: c.name, manual: c.manuallyAdded })).sort((a, b) => a.name.localeCompare(b.name)),
  })).filter((g) => g.items.length > 0);

  // ---- role × skill matrix (Required-level and Average-gap modes, filterable client-side)
  const mx = await roleItemMatrix(organisationId, "skill", gaps);
  const roleMeta = new Map(roles.map((r) => [r.title, r]));
  const skillMeta = new Map(liveSkills.map((s) => [s.id, s]));
  const departments = [...new Set(employees.map((e) => e.department).filter(Boolean) as string[])].sort();
  const levels = [...new Set(employees.map((e) => labelOf(e.jobLevel)).filter((l) => l !== "—"))].sort();
  const dIdx = new Map(departments.map((d, i) => [d, i]));
  const lIdx = new Map(levels.map((l, i) => [l, i]));
  const records: DashboardData["matrix"]["records"] = {};
  for (const g of gaps) {
    if (g.itemType !== "skill") continue;
    (records[`${g.role}|${g.itemKey}`] ||= []).push([dIdx.get(g.department) ?? -1, lIdx.get(labelOf(g.level)) ?? -1, Math.round(g.current * 100) / 100, Math.round(g.gap * 100) / 100, g.employeeName]);
  }
  const required: Record<string, number> = {};
  for (const [k, c] of Object.entries(mx.cells)) if (c.required != null) required[k] = c.required;

  // ---- highlights
  const [model, programmes, plan, devReqs, reqItems] = await Promise.all([
    computeReportModel(organisationId, { gaps }),
    getProgrammes(organisationId),
    prisma.calendarPlan.findUnique({ where: { organisationId }, include: { events: { orderBy: { startDate: "asc" } } } }),
    prisma.devRequest.findMany({ where: { survey: { organisationId } }, select: { what: true } }),
    prisma.tniRequestItem.findMany({ where: { organisationId }, select: { requesters: true } }),
  ]);
  const maxPriority = Math.max(1, ...programmes.map((p) => p.priority));
  let roadmap: DashboardData["highlights"]["roadmap"] = [];
  let roadmapStatus = "draft";
  try {
    const rm = await computeRoadmap(organisationId);
    roadmapStatus = rm.status;
    roadmap = rm.quarters.map((q) => ({ key: q.key, label: q.label, blocked: q.blocked, reason: q.reason ?? null, progs: q.progs.map((p) => p.name) }));
  } catch { /* roadmap not available yet */ }

  // Blackout windows: calendar plan + roadmap constraints, de-duplicated.
  const bl = new Map<string, true>();
  const addBl = (arr: { start?: string; end?: string; label?: string }[]) => arr.forEach((b) => { if (b?.start && b?.end) bl.set(`${b.start.slice(0, 10)}|${b.end.slice(0, 10)}`, true); });
  try { addBl(plan?.blackoutsJson ? JSON.parse(plan.blackoutsJson) : []); } catch { /* ignore */ }
  try { const rp = await prisma.roadmapPlan.findUnique({ where: { organisationId }, select: { constraintsJson: true } }); addBl(rp?.constraintsJson ? (JSON.parse(rp.constraintsJson).blackouts ?? []) : []); } catch { /* ignore */ }

  const events = (plan?.events ?? []).filter((e) => e.status === "Scheduled");
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const upcoming = events.filter((e) => e.endDate >= today);
  const nextFive = (upcoming.length ? upcoming : events).slice(0, 5);

  return {
    orgName: org.name,
    anchor,
    framework: {
      version: currentVersion?.version ?? org.frameworkVersion, locked: currentVersion?.status === "locked",
      roles: roles.length, skills: liveSkills.length, domains: new Set(liveSkills.map((s) => s.domainId).filter(Boolean)).size,
      competencies: liveComps.length, c1Skills: c1Skills.length, c1Competencies: liveComps.filter((c) => c.criticality === "C1").length,
      addedCount: added.length, retiredCount: retired.length,
      c1List: c1Skills.map((s) => ({ name: s.name, domain: s.domain?.name ?? null, required: reqOf(s) })).sort((a, b) => (a.domain ?? "").localeCompare(b.domain ?? "") || a.name.localeCompare(b.name)),
      compsByCrit, added, retired,
    },
    headcount: {
      total: employees.length,
      byDept: tally(employees.map((e) => e.department ?? "Unassigned")),
      byLevel: tally(employees.map((e) => (e.jobLevel ? labelOf(e.jobLevel) : "Unassigned"))),
      byRole: tally(employees.map((e) => e.jobRole ?? "Unassigned")),
    },
    matrix: {
      roles: mx.roles.map((t) => ({ title: t, department: roleMeta.get(t)?.department ?? null, level: roleMeta.get(t)?.jobLevel ? labelOf(roleMeta.get(t)!.jobLevel) : null })),
      items: mx.items.map((it) => ({ key: it.key, name: it.name, domain: skillMeta.get(it.key)?.domain?.name ?? null, criticality: it.criticality })),
      required, departments, levels, records,
    },
    domainGap: domainGaps(gaps),
    compGap: head.items.filter((i) => i.itemType === "competency").map((i) => ({ name: i.name, gap: i.gap, criticality: i.criticality })),
    highlights: {
      avgGap: head.avgGap, perceptionPct: head.perceptionPct, c1Gaps: head.c1Gaps,
      findings: model.narrative.topFindings.slice(0, 3), reportStatus: model.cover.status, reportVersion: model.cover.version,
      programmes: programmes.slice(0, 5).map((p) => { const b = priorityBand(p.priority, true, maxPriority); return { name: p.name, domain: p.domain, headcount: p.headcount, band: b.t, bandCls: b.cls, criticality: p.criticality }; }),
      programmeCount: programmes.length,
      requests: reqItems.length ? reqItems.reduce((a, r) => a + r.requesters, 0) : devReqs.length,
      demandItems: reqItems.length ? reqItems.length : new Set(devReqs.map((r) => r.what.trim().toLowerCase().replace(/\s+/g, " ")).filter(Boolean)).size,
      roadmap, roadmapStatus,
      calendar: {
        status: plan?.status ?? "not drafted",
        scheduled: events.length,
        people: events.reduce((a, e) => a + e.headcount, 0),
        cohorts: new Set(events.map((e) => `${e.programmeId ?? e.name}|${e.cohortIndex ?? e.cohort ?? ""}`)).size,
        blackouts: bl.size,
        next: nextFive.map((e) => ({ name: e.name, start: e.startDate.toISOString().slice(0, 10), end: e.endDate.toISOString().slice(0, 10), cohort: e.cohort, headcount: e.headcount, mode: e.deliveryMode })),
      },
    },
  };
}

// Gap computation engine (BRD §6.8, §2.4) — shared by Survey Analysis (Phase 4) and Gap
// Analysis / TNA (Phase 5). Gap = required (framework) − current (manager rating where present,
// else self as low-confidence fallback, BRD §6.4). Perception gap = self − manager.
import "server-only";
import { prisma } from "@/lib/db/prisma";
import { getRoleInstrument } from "@/lib/survey/instrument";
import { CRIT_WEIGHT, type Criticality } from "@/lib/constants";

export interface EmployeeGap {
  employeeId: string;
  employeeName: string;
  department: string;
  businessUnit: string | null;
  role: string;
  level: string;
  itemType: "skill" | "competency";
  itemKey: string;
  name: string;
  domain: string | null;
  criticality: string;
  required: number;
  self: number | null;
  manager: number | null; // effective (calibrated where a calibration exists), used for the gap
  managerOriginal: number | null; // the manager's original rating, used for the perception gap
  current: number; // anchor
  gap: number; // max(0, required - current)
  perception: number | null; // self - managerOriginal (never hidden by calibration)
  lowConfidence: boolean; // no manager rating
  calibrated: boolean; // a Department Head calibrated the manager rating for this item
}

interface RatingMaps { self: Map<string, number>; manager: Map<string, number> }

/** Calibrated levels keyed `${employeeId}:${itemType}:${itemKey}` (action = calibrate only). */
async function calibrationMap(organisationId: string): Promise<Map<string, number>> {
  const cals = await prisma.ratingCalibration.findMany({ where: { organisationId, action: "calibrate", calibratedLevel: { not: null } } });
  const m = new Map<string, number>();
  for (const c of cals) if (c.calibratedLevel != null) m.set(`${c.employeeId}:${c.itemType}:${c.itemKey}`, c.calibratedLevel);
  return m;
}

/** All per-employee, per-item gap records for the org (only items that have at least one rating). */
export async function computeEmployeeGaps(organisationId: string): Promise<EmployeeGap[]> {
  const employees = await prisma.employee.findMany({ where: { organisationId, active: true } });
  const survey = await prisma.survey.findFirst({ where: { organisationId }, orderBy: { createdAt: "desc" } });
  if (!survey) return [];

  // Ratings keyed by employee.
  const responses = await prisma.surveyResponse.findMany({
    where: { surveyId: survey.id, status: "submitted" },
    include: { ratings: true },
  });
  const byEmp = new Map<string, RatingMaps>();
  for (const r of responses) {
    const m = byEmp.get(r.employeeId) || { self: new Map(), manager: new Map() };
    for (const rt of r.ratings) (r.raterType === "self" ? m.self : m.manager).set(`${rt.itemType}:${rt.itemKey}`, rt.level);
    byEmp.set(r.employeeId, m);
  }
  const calMap = await calibrationMap(organisationId);

  // Cache instruments per role title.
  const instCache = new Map<string, Awaited<ReturnType<typeof getRoleInstrument>>>();
  const out: EmployeeGap[] = [];

  for (const e of employees) {
    const roleKey = e.jobRole.toLowerCase();
    let inst = instCache.get(roleKey);
    if (!inst) { inst = await getRoleInstrument(organisationId, e.jobRole); instCache.set(roleKey, inst); }
    const ratings = byEmp.get(e.id);
    if (!ratings) continue;

    const push = (itemType: "skill" | "competency", itemKey: string, name: string, domain: string | null, criticality: string, required: number) => {
      const self = ratings.self.get(`${itemType}:${itemKey}`) ?? null;
      const managerOriginal = ratings.manager.get(`${itemType}:${itemKey}`) ?? null;
      const calibrated = calMap.get(`${e.id}:${itemType}:${itemKey}`);
      // Effective manager value drives the gap/ranking; the original drives the perception gap.
      const manager = calibrated ?? managerOriginal;
      const current = manager ?? self;
      if (current == null) return;
      out.push({
        employeeId: e.id, employeeName: e.fullName, department: e.department, businessUnit: e.businessUnit,
        role: e.jobRole, level: e.jobLevel, itemType, itemKey, name, domain, criticality,
        required, self, manager, managerOriginal, current, gap: Math.max(0, required - current),
        perception: self != null && managerOriginal != null ? self - managerOriginal : null,
        lowConfidence: managerOriginal == null, calibrated: calibrated != null,
      });
    };
    inst.skills.forEach((s) => push("skill", s.skillId, s.name, s.domain, s.criticality, s.requiredLevel));
    inst.competencies.forEach((c) => push("competency", c.competencyId, c.name, null, "C2", c.requiredLevel));
  }
  return out;
}

// --- Aggregations -----------------------------------------------------------

export interface ItemGap {
  itemType: "skill" | "competency"; itemKey: string; name: string; domain: string | null;
  criticality: string; avgRequired: number; avgCurrent: number; gap: number; headcount: number; departments: string[];
}

/** Aggregate to one row per item (skill/competency): avg gap and headcount carrying a gap. */
export function aggregateByItem(gaps: EmployeeGap[]): ItemGap[] {
  const map = new Map<string, { g: EmployeeGap[]; depts: Set<string> }>();
  for (const g of gaps) {
    const k = `${g.itemType}:${g.itemKey}`;
    const e = map.get(k) || { g: [], depts: new Set<string>() };
    e.g.push(g); e.depts.add(g.department); map.set(k, e);
  }
  const rows: ItemGap[] = [];
  for (const { g, depts } of map.values()) {
    const withGap = g.filter((x) => x.gap > 0);
    const avgReq = avg(g.map((x) => x.required));
    const avgCur = avg(g.map((x) => x.current));
    rows.push({
      itemType: g[0].itemType, itemKey: g[0].itemKey, name: g[0].name, domain: g[0].domain,
      criticality: g[0].criticality, avgRequired: round1(avgReq), avgCurrent: round1(avgCur),
      gap: round1(Math.max(0, avgReq - avgCur)), headcount: withGap.length, departments: [...depts],
    });
  }
  return rows.sort((a, b) => b.gap - a.gap);
}

/** Priority score (BRD §2.4). individual: gap×crit; aggregate: gap×crit×headcount. */
export function priorityScore(gap: number, criticality: string, headcount?: number): number {
  const w = CRIT_WEIGHT[(criticality as Criticality)] ?? 2;
  const base = gap * w;
  return headcount != null ? base * headcount : base;
}

/**
 * Priority band (BRD §2.4). Cut-points are "configurable per engagement" — when a dataset's
 * `maxScore` is supplied we band relative to it (High ≥ 50% of the top score, Medium ≥ 20%),
 * which adapts to the org's scale and proficiency range. Absolute defaults are the fallback.
 */
export function priorityBand(score: number, aggregate: boolean, maxScore?: number): { t: "High" | "Medium" | "Low"; cls: string } {
  if (maxScore && maxScore > 0) {
    if (score >= 0.5 * maxScore) return { t: "High", cls: "hi" };
    if (score >= 0.2 * maxScore) return { t: "Medium", cls: "mod" };
    return { t: "Low", cls: "ok" };
  }
  if (aggregate) {
    if (score >= 900) return { t: "High", cls: "hi" };
    if (score >= 450) return { t: "Medium", cls: "mod" };
    return { t: "Low", cls: "ok" };
  }
  if (score >= 4.5) return { t: "High", cls: "hi" };
  if (score >= 3.0) return { t: "Medium", cls: "mod" };
  return { t: "Low", cls: "ok" };
}

export function domainGaps(gaps: EmployeeGap[]): { domain: string; gap: number }[] {
  const map = new Map<string, number[]>();
  gaps.filter((g) => g.itemType === "skill" && g.domain).forEach((g) => {
    const a = map.get(g.domain!) || []; a.push(g.gap); map.set(g.domain!, a);
  });
  return [...map.entries()].map(([domain, arr]) => ({ domain, gap: round1(avg(arr)) })).sort((a, b) => b.gap - a.gap);
}

// --- Single-employee gap profile (BRD §6.8 drill-down) -----------------------
export interface ProfileItem { name: string; domain: string | null; criticality: string; required: number; self: number | null; manager: number | null; managerOriginal: number | null; current: number | null; gap: number; perception: number | null; calibrated: boolean }
export interface EmployeeProfile {
  employeeId: string; name: string; role: string; department: string; level: string; managerName: string | null;
  skills: ProfileItem[]; competencies: ProfileItem[];
  avgSkillGap: number; avgCompGap: number; biggest: { name: string; gap: number } | null;
}

/** Full gap profile for one employee — every mapped role item, rated or not. */
export async function computeEmployeeProfile(organisationId: string, employeeId: string): Promise<EmployeeProfile | null> {
  const emp = await prisma.employee.findFirst({ where: { id: employeeId, organisationId }, include: { manager: true } });
  if (!emp) return null;
  const inst = await getRoleInstrument(organisationId, emp.jobRole);
  const survey = await prisma.survey.findFirst({ where: { organisationId }, orderBy: { createdAt: "desc" } });
  const responses = survey ? await prisma.surveyResponse.findMany({ where: { surveyId: survey.id, employeeId }, include: { ratings: true } }) : [];
  const self = new Map<string, number>(), manager = new Map<string, number>();
  responses.forEach((r) => r.ratings.forEach((rt) => (r.raterType === "self" ? self : manager).set(`${rt.itemType}:${rt.itemKey}`, rt.level)));
  const calMap = await calibrationMap(organisationId);

  const build = (itemType: "skill" | "competency", key: string, name: string, domain: string | null, criticality: string, required: number): ProfileItem => {
    const s = self.get(`${itemType}:${key}`) ?? null;
    const mOriginal = manager.get(`${itemType}:${key}`) ?? null;
    const calibrated = calMap.get(`${employeeId}:${itemType}:${key}`);
    const m = calibrated ?? mOriginal; // effective manager value for the gap
    const current = m ?? s;
    return { name, domain, criticality, required, self: s, manager: m, managerOriginal: mOriginal, current, gap: current == null ? 0 : Math.max(0, required - current), perception: s != null && mOriginal != null ? s - mOriginal : null, calibrated: calibrated != null };
  };
  const skills = inst.skills.map((sk) => build("skill", sk.skillId, sk.name, sk.domain, sk.criticality, sk.requiredLevel)).sort((a, b) => b.gap - a.gap);
  const competencies = inst.competencies.map((c) => build("competency", c.competencyId, c.name, null, "C2", c.requiredLevel)).sort((a, b) => b.gap - a.gap);

  const sg = skills.filter((x) => x.current != null).map((x) => x.gap);
  const cg = competencies.filter((x) => x.current != null).map((x) => x.gap);
  const all = [...skills, ...competencies].filter((x) => x.gap > 0).sort((a, b) => b.gap - a.gap);
  return {
    employeeId: emp.id, name: emp.fullName, role: emp.jobRole, department: emp.department, level: emp.jobLevel,
    managerName: emp.manager?.fullName ?? null,
    skills, competencies,
    avgSkillGap: round1(avg(sg)), avgCompGap: round1(avg(cg)), biggest: all[0] ? { name: all[0].name, gap: all[0].gap } : null,
  };
}

// --- Perception gap (self − manager), BRD §6.8 -------------------------------
export interface PerceptionRow { itemType: string; itemKey: string; name: string; avgSelf: number; avgManager: number; delta: number; over: number; under: number; aligned: number; head: number }

export function perceptionRows(gaps: EmployeeGap[]): PerceptionRow[] {
  const map = new Map<string, EmployeeGap[]>();
  gaps.filter((g) => g.perception != null).forEach((g) => {
    const k = `${g.itemType}:${g.itemKey}`; const a = map.get(k) || []; a.push(g); map.set(k, a);
  });
  return [...map.values()].map((g) => {
    const selfs = g.map((x) => x.self!).filter((v) => v != null);
    // Perception is measured against the manager's ORIGINAL rating, never the calibrated value.
    const mgrs = g.map((x) => x.managerOriginal!).filter((v) => v != null);
    return {
      itemType: g[0].itemType, itemKey: g[0].itemKey, name: g[0].name,
      avgSelf: round1(avg(selfs)), avgManager: round1(avg(mgrs)), delta: round1(avg(selfs) - avg(mgrs)),
      over: g.filter((x) => (x.perception ?? 0) > 0).length, under: g.filter((x) => (x.perception ?? 0) < 0).length,
      aligned: g.filter((x) => (x.perception ?? 0) === 0).length, head: g.length,
    };
  }).sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta));
}

// --- Role-by-item matrix (required / gap), BRD §6.8 --------------------------
export interface MatrixData {
  roles: string[];
  items: { key: string; name: string; criticality: string }[];
  cells: Record<string, { required: number | null; gap: number | null }>; // key `${role}|${itemKey}`
}

// Canonical role order (prototype v2.0): frontline → leadership, used everywhere roles are placed
// so the Required and Gap matrices (and any role list) stay in sync. Ordered by the role's job
// level (band rank, else the numeric part of the code), then its type, then title.
const TYPE_RANK: Record<string, number> = { frontline: 0, "individual contributor": 1, specialist: 2, supervisor: 3, manager: 4, leader: 5, executive: 6 };

/** Sort key per role title: [levelRank, typeRank, title]. */
export async function roleOrderKeys(organisationId: string): Promise<Map<string, [number, number, string]>> {
  const [roles, bands] = await Promise.all([
    prisma.role.findMany({ where: { organisationId }, select: { title: true, jobLevel: true, type: true } }),
    prisma.jobLevelBand.findMany({ where: { organisationId }, select: { code: true, name: true, rank: true } }),
  ]);
  const bandRank = new Map<string, number>();
  bands.forEach((b) => { bandRank.set(b.code.toLowerCase(), b.rank); bandRank.set(b.name.toLowerCase(), b.rank); });
  const levelRank = (lvl: string | null) => {
    if (!lvl) return 999;
    const r = bandRank.get(lvl.toLowerCase());
    if (r != null) return r;
    const n = lvl.match(/\d+/);
    return n ? Number(n[0]) : 999;
  };
  return new Map(roles.map((r) => [r.title, [levelRank(r.jobLevel), TYPE_RANK[(r.type || "").toLowerCase()] ?? 99, r.title]]));
}

/** Sort role titles into canonical order (unknown titles last, alphabetical). */
export function sortRoles<T>(items: T[], title: (t: T) => string, keys: Map<string, [number, number, string]>): T[] {
  const k = (t: T): [number, number, string] => keys.get(title(t)) ?? [999, 99, title(t)];
  return [...items].sort((a, b) => { const x = k(a), y = k(b); return x[0] - y[0] || x[1] - y[1] || x[2].localeCompare(y[2]); });
}

/** Build a role × item matrix for skills or competencies (required level and gap per cell). */
export async function roleItemMatrix(organisationId: string, itemType: "skill" | "competency", gaps: EmployeeGap[]): Promise<MatrixData> {
  const roles = sortRoles(await prisma.role.findMany({
    where: { organisationId },
    include: itemType === "skill"
      ? { roleSkills: { include: { skill: true } } }
      : { roleCompetencies: { include: { competency: true } } },
  }), (r) => r.title, await roleOrderKeys(organisationId));
  const itemMap = new Map<string, { key: string; name: string; criticality: string }>();
  const required = new Map<string, number>(); // `${role}|${key}`
  for (const r of roles) {
    if (itemType === "skill") {
      for (const rs of (r as typeof roles[number] & { roleSkills: { skill: { id: string; name: string; retired: boolean; criticality: string }; requiredLevel: number }[] }).roleSkills) {
        if (rs.skill.retired) continue;
        itemMap.set(rs.skill.id, { key: rs.skill.id, name: rs.skill.name, criticality: rs.skill.criticality });
        required.set(`${r.title}|${rs.skill.id}`, rs.requiredLevel);
      }
    } else {
      for (const rc of (r as typeof roles[number] & { roleCompetencies: { competency: { id: string; name: string; retired: boolean }; requiredLevel: number }[] }).roleCompetencies) {
        if (rc.competency.retired) continue;
        itemMap.set(rc.competency.id, { key: rc.competency.id, name: rc.competency.name, criticality: "C2" });
        required.set(`${r.title}|${rc.competency.id}`, rc.requiredLevel);
      }
    }
  }
  // Average current per role×item from the gap records.
  const curAgg = new Map<string, number[]>();
  gaps.filter((g) => g.itemType === itemType).forEach((g) => {
    const k = `${g.role}|${g.itemKey}`; const a = curAgg.get(k) || []; a.push(g.current); curAgg.set(k, a);
  });

  const cells: MatrixData["cells"] = {};
  for (const [k, req] of required) {
    const cur = curAgg.get(k);
    cells[k] = { required: req, gap: cur ? round1(Math.max(0, req - avg(cur))) : null };
  }
  return { roles: roles.map((r) => r.title), items: [...itemMap.values()].sort((a, b) => a.name.localeCompare(b.name)), cells };
}

/** Confirmed focus-group triangulation direction per canonical item (for gap-row tags). */
export async function triangulationTags(organisationId: string): Promise<Map<string, string>> {
  const themes = await prisma.theme.findMany({ where: { organisationId, status: "confirmed", surveyRelation: { not: null }, linkedItemKey: { not: null } } });
  const m = new Map<string, string>();
  themes.forEach((t) => { if (t.linkedItemKey && t.surveyRelation) m.set(t.linkedItemKey, t.surveyRelation); });
  return m;
}

const avg = (a: number[]) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0);
const round1 = (n: number) => Math.round(n * 10) / 10;

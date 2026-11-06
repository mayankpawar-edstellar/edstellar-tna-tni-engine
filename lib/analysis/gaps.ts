// Gap computation engine (BRD §6.8, §2.4) — shared by Survey Analysis, Gap Analysis, Consolidation,
// TNA/TNI, IDPs, paths, dashboards and the portals. Gap = required (framework) − current, where
// current follows the org's configurable anchor (v2.1 decision 1: Manager default / Average / Lower),
// a Department Head calibration replaces the manager value first, and self is the low-confidence
// fallback under every anchor. Perception gap = self − the manager's ORIGINAL rating.
import "server-only";
import { prisma } from "@/lib/db/prisma";
import { getRoleInstrument, getAllRoleInstruments, DEFAULT_SHAPE } from "@/lib/survey/instrument";
import { CRIT_WEIGHT, type Criticality } from "@/lib/constants";
import { getOrgSettings } from "@/lib/settings";
import { resolveCurrent, perceptionClass, critOf, coverageBand, bandLabel, type GapAnchor, type PerceptionClass } from "@/lib/rules";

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
  criticalityDefaulted: boolean; // no criticality on the item or its domain → C2 (flagged)
  requiredDefaulted: boolean; // competency without a required level → 3 (flagged)
}

interface RatingMaps { self: Map<string, number>; manager: Map<string, number> }

/** Calibrated levels keyed `${employeeId}:${itemType}:${itemKey}` (action = calibrate only). */
async function calibrationMap(organisationId: string): Promise<Map<string, number>> {
  const cals = await prisma.ratingCalibration.findMany({ where: { organisationId, action: "calibrate", calibratedLevel: { not: null } } });
  const m = new Map<string, number>();
  for (const c of cals) if (c.calibratedLevel != null) m.set(`${c.employeeId}:${c.itemType}:${c.itemKey}`, c.calibratedLevel);
  return m;
}

/** The org's active current-level anchor (Programme Admin setting, §6.8). */
export async function getGapAnchor(organisationId: string): Promise<GapAnchor> {
  return (await getOrgSettings(organisationId)).gapAnchor;
}

/**
 * All per-employee, per-item gap records for the org (only items that have at least one rating).
 * Employees flagged excludedFromAssessment (a Required value missing, decision 9) are left out.
 * Pass `anchor` to override the org setting (e.g. a saved view preview).
 */
export async function computeEmployeeGaps(organisationId: string, opts: { anchor?: GapAnchor } = {}): Promise<EmployeeGap[]> {
  const anchor = opts.anchor ?? (await getGapAnchor(organisationId));
  const employees = await prisma.employee.findMany({ where: { organisationId, active: true, excludedFromAssessment: false } });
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
    if (!e.jobRole) continue;
    const roleKey = e.jobRole.toLowerCase();
    let inst = instCache.get(roleKey);
    if (!inst) { inst = await getRoleInstrument(organisationId, e.jobRole); instCache.set(roleKey, inst); }
    const ratings = byEmp.get(e.id);
    if (!ratings) continue;

    const push = (itemType: "skill" | "competency", itemKey: string, name: string, domain: string | null, criticality: string, required: number, flags: { crit?: boolean; req?: boolean }) => {
      const self = ratings.self.get(`${itemType}:${itemKey}`) ?? null;
      const managerOriginal = ratings.manager.get(`${itemType}:${itemKey}`) ?? null;
      const calibrated = calMap.get(`${e.id}:${itemType}:${itemKey}`);
      // Effective manager value (calibrated where present) feeds the anchor; the original drives perception.
      const manager = calibrated ?? managerOriginal;
      const current = resolveCurrent(self, manager, anchor);
      if (current == null) return;
      out.push({
        employeeId: e.id, employeeName: e.fullName, department: e.department ?? "—", businessUnit: e.businessUnit,
        role: e.jobRole!, level: e.jobLevel ?? "—", itemType, itemKey, name, domain, criticality,
        required, self, manager, managerOriginal, current, gap: Math.max(0, required - current),
        perception: self != null && managerOriginal != null ? self - managerOriginal : null,
        lowConfidence: managerOriginal == null, calibrated: calibrated != null,
        criticalityDefaulted: !!flags.crit, requiredDefaulted: !!flags.req,
      });
    };
    inst.skills.forEach((s) => push("skill", s.skillId, s.name, s.domain, s.criticality, s.requiredLevel, { crit: s.criticalityDefaulted }));
    inst.competencies.forEach((c) => push("competency", c.competencyId, c.name, null, c.criticality, c.requiredLevel, { req: c.requiredDefaulted }));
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
export interface ProfileItem { itemType: "skill" | "competency"; itemKey: string; name: string; domain: string | null; criticality: string; required: number; self: number | null; manager: number | null; managerOriginal: number | null; current: number | null; gap: number; perception: number | null; calibrated: boolean }
export interface EmployeeProfile {
  employeeId: string; name: string; role: string; department: string; level: string; managerName: string | null; anchor: GapAnchor;
  /** Level as "<code> · <name>" from the org's job-level bands (falls back to the raw level). */
  levelLabel?: string; businessUnit?: string | null;
  skills: ProfileItem[]; competencies: ProfileItem[];
  avgSkillGap: number; avgCompGap: number; biggest: { name: string; gap: number } | null;
}

/** Full gap profile for one employee — every mapped role item, rated or not. */
export async function computeEmployeeProfile(organisationId: string, employeeId: string, opts: { anchor?: GapAnchor } = {}): Promise<EmployeeProfile | null> {
  const emp = await prisma.employee.findFirst({ where: { id: employeeId, organisationId }, include: { manager: true } });
  if (!emp) return null;
  const anchor = opts.anchor ?? (await getGapAnchor(organisationId));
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
    const current = resolveCurrent(s, m, anchor);
    return { itemType, itemKey: key, name, domain, criticality, required, self: s, manager: m, managerOriginal: mOriginal, current, gap: current == null ? 0 : Math.max(0, required - current), perception: s != null && mOriginal != null ? s - mOriginal : null, calibrated: calibrated != null };
  };
  const skills = inst.skills.map((sk) => build("skill", sk.skillId, sk.name, sk.domain, sk.criticality, sk.requiredLevel)).sort((a, b) => b.gap - a.gap);
  const competencies = inst.competencies.map((c) => build("competency", c.competencyId, c.name, null, c.criticality, c.requiredLevel)).sort((a, b) => b.gap - a.gap);

  const sg = skills.filter((x) => x.current != null).map((x) => x.gap);
  const cg = competencies.filter((x) => x.current != null).map((x) => x.gap);
  const all = [...skills, ...competencies].filter((x) => x.gap > 0).sort((a, b) => b.gap - a.gap);
  return {
    employeeId: emp.id, name: emp.fullName, role: emp.jobRole ?? "—", department: emp.department ?? "—", level: emp.jobLevel ?? "—",
    managerName: emp.manager?.fullName ?? null, anchor,
    levelLabel: (await levelLabels(organisationId))(emp.jobLevel), businessUnit: emp.businessUnit,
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
      // Classes use the shared 0.3 threshold (decision 4) — identical on every surface incl. the report.
      over: g.filter((x) => perceptionClass(x.perception) === "Over-confident").length,
      under: g.filter((x) => perceptionClass(x.perception) === "Under-confident").length,
      aligned: g.filter((x) => perceptionClass(x.perception) === "Aligned").length, head: g.length,
    };
  }).sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta));
}

// --- Role-by-item matrix (required / gap), BRD §6.8 --------------------------
export interface MatrixData {
  roles: string[];
  items: { key: string; name: string; criticality: string }[];
  cells: Record<string, { required: number | null; gap: number | null; avgCurrent: number | null; rated: number }>; // key `${role}|${itemKey}`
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
      ? { roleSkills: { include: { skill: { include: { domain: true } } } } }
      : { roleCompetencies: { include: { competency: true } } },
  }), (r) => r.title, await roleOrderKeys(organisationId));
  const itemMap = new Map<string, { key: string; name: string; criticality: string }>();
  const required = new Map<string, number>(); // `${role}|${key}`
  for (const r of roles) {
    if (itemType === "skill") {
      for (const rs of (r as typeof roles[number] & { roleSkills: { skill: { id: string; name: string; retired: boolean; criticality: string | null; domain: { criticality: string | null } | null }; requiredLevel: number }[] }).roleSkills) {
        if (rs.skill.retired) continue;
        itemMap.set(rs.skill.id, { key: rs.skill.id, name: rs.skill.name, criticality: critOf(rs.skill.criticality, rs.skill.domain?.criticality).crit });
        required.set(`${r.title}|${rs.skill.id}`, rs.requiredLevel);
      }
    } else {
      for (const rc of (r as typeof roles[number] & { roleCompetencies: { competency: { id: string; name: string; retired: boolean; criticality: string }; requiredLevel: number }[] }).roleCompetencies) {
        if (rc.competency.retired) continue;
        itemMap.set(rc.competency.id, { key: rc.competency.id, name: rc.competency.name, criticality: rc.competency.criticality || "C2" });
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
    // Role-by-item current = the plain average of the anchored ratings of employees in that role.
    cells[k] = { required: req, gap: cur ? round1(Math.max(0, req - avg(cur))) : null, avgCurrent: cur ? round1(avg(cur)) : null, rated: cur?.length ?? 0 };
  }
  return { roles: roles.map((r) => r.title), items: [...itemMap.values()].sort((a, b) => a.name.localeCompare(b.name)), cells };
}

// --- Job-level labels (BRD §7.1: bands display as "<code> · <name>") ----------
/** Resolver from an employee's stored level (band code or name) to "<code> · <name>". */
export async function levelLabels(organisationId: string): Promise<(level: string | null | undefined) => string> {
  const bands = await prisma.jobLevelBand.findMany({ where: { organisationId }, select: { code: true, name: true } });
  const m = new Map<string, string>();
  bands.forEach((b) => { const l = bandLabel(b.code, b.name); m.set(b.code.toLowerCase(), l); m.set(b.name.toLowerCase(), l); });
  return (level) => (!level ? "—" : m.get(level.toLowerCase()) ?? level);
}

// --- Response coverage (BRD §6.8) ---------------------------------------------
export interface ItemCoverage { rated: number; inScope: number; pct: number; lowConfidence: boolean }

/**
 * Coverage per item = rated ÷ in-scope headcount. In-scope = active, assessable employees whose role
 * requires the item; rated = distinct employees with a gap record (a usable current level) for it.
 * Items below 60 % are low-confidence and must not drive spend (TNI / budget exclude them).
 * Keyed by itemKey. Pass `employeeIds` to restrict both sides to a viewer's scope.
 */
export async function itemCoverage(organisationId: string, gaps: EmployeeGap[], opts: { employeeIds?: Iterable<string> } = {}): Promise<Map<string, ItemCoverage>> {
  const only = opts.employeeIds ? new Set(opts.employeeIds) : null;
  const [employees, instruments] = await Promise.all([
    prisma.employee.findMany({ where: { organisationId, active: true, excludedFromAssessment: false, jobRole: { not: null } }, select: { id: true, jobRole: true } }),
    getAllRoleInstruments(organisationId, DEFAULT_SHAPE),
  ]);
  const itemsByRole = new Map<string, string[]>();
  instruments.forEach((i) => itemsByRole.set(i.roleTitle.toLowerCase(), [...i.skills.map((s) => s.skillId), ...i.competencies.map((c) => c.competencyId)]));
  const inScope = new Map<string, number>();
  for (const e of employees) {
    if (only && !only.has(e.id)) continue;
    for (const k of itemsByRole.get((e.jobRole || "").toLowerCase()) || []) inScope.set(k, (inScope.get(k) || 0) + 1);
  }
  const rated = new Map<string, Set<string>>();
  for (const g of gaps) {
    if (only && !only.has(g.employeeId)) continue;
    const s = rated.get(g.itemKey) || new Set<string>(); s.add(g.employeeId); rated.set(g.itemKey, s);
  }
  const out = new Map<string, ItemCoverage>();
  for (const k of new Set([...inScope.keys(), ...rated.keys()])) {
    const r = rated.get(k)?.size ?? 0, n = inScope.get(k) ?? 0;
    const pct = n ? Math.round((r / n) * 100) : 0;
    out.set(k, { rated: r, inScope: n, pct, lowConfidence: coverageBand(pct).lowConfidence });
  }
  return out;
}

// --- Perception by department (BRD §6.8 Perception tab, TNA report) -----------
export interface DeptPerception { department: string; avgSelf: number; avgManager: number; delta: number; cls: PerceptionClass | null; head: number }

/** Self vs the manager's ORIGINAL rating per department, sorted by |Δ| descending (0.3 classes). */
export function perceptionByDepartment(gaps: EmployeeGap[]): DeptPerception[] {
  const map = new Map<string, EmployeeGap[]>();
  gaps.filter((g) => g.perception != null).forEach((g) => { const a = map.get(g.department) || []; a.push(g); map.set(g.department, a); });
  return [...map.entries()].map(([department, g]) => {
    const s = avg(g.map((x) => x.self!)), m = avg(g.map((x) => x.managerOriginal!));
    const delta = round1(s - m);
    return { department, avgSelf: round1(s), avgManager: round1(m), delta, cls: perceptionClass(delta), head: new Set(g.map((x) => x.employeeId)).size };
  }).sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta));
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

// Server-side payload for the Gap Analysis screen (BRD §6.8). Built once per request for the viewer's
// data scope (admin / HR = organisation; Department Head = department; Manager = team) on the active
// anchor — or an override anchor when a saved view is reopened as a preview. The client filters and
// aggregates the raw gap records so tab / toggle / filter changes never lose state.
import "server-only";
import { prisma } from "@/lib/db/prisma";
import type { SessionUser } from "@/lib/auth/session";
import { employeeScopeWhere, resolveEmployeeContext } from "@/lib/auth/scope";
import { can } from "@/lib/auth/rbac";
import { ROLE_META, PROFICIENCY_SCALE } from "@/lib/constants";
import { getAllRoleInstruments, DEFAULT_SHAPE } from "@/lib/survey/instrument";
import { computeEmployeeGaps, getGapAnchor, roleItemMatrix, roleOrderKeys, sortRoles, type MatrixData } from "@/lib/analysis/gaps";
import { bandLabel, type GapAnchor } from "@/lib/rules";
import { getT } from "@/lib/i18n/server";

export interface GapRecord {
  e: string; // employeeId
  t: "skill" | "competency";
  k: string; // itemKey
  req: number;
  self: number | null;
  mgr: number | null; // effective manager value (calibrated where present)
  mgrO: number | null; // original manager rating (perception)
  cur: number; // anchored current
  gap: number;
  cal: boolean;
  low: boolean; // no manager rating — self fallback
}
export interface GapEmployee { id: string; name: string; dept: string; bu: string | null; role: string; levelKey: string; levelLabel: string; hasManager: boolean }
export interface GapItemMeta { type: "skill" | "competency"; key: string; name: string; domain: string | null; criticality: string }
export interface GapTheme { name: string; item: string | null; itemKey: string | null; direction: string; rootCause: string }

export interface GapData {
  anchor: GapAnchor; // anchor the figures below were computed on
  orgAnchor: GapAnchor; // the organisation's active anchor
  canSetAnchor: boolean; // Programme Admin (org.setup F)
  scope: { kind: string; label: string };
  scale: { level: number; name: string; descriptor: string }[];
  employees: GapEmployee[]; // assessable in-scope roster (the coverage denominator and the look-up list)
  items: GapItemMeta[];
  roleItems: Record<string, Record<string, number>>; // role title → itemKey → required level
  roles: string[]; // canonical role order
  records: GapRecord[];
  matrixSkills: MatrixData;
  matrixComps: MatrixData;
  departments: string[];
  businessUnits: string[];
  levels: { key: string; label: string }[];
  themes: GapTheme[];
  themeByItem: Record<string, { name: string; direction: string | null; rootCause: string }>;
}

export async function buildGapData(organisationId: string, user: SessionUser, opts: { anchor?: GapAnchor } = {}): Promise<GapData> {
  const orgAnchor = await getGapAnchor(organisationId);
  const anchor = opts.anchor ?? orgAnchor;
  const scopeKind = ROLE_META[user.role].scope;

  // In-scope, assessable roster (excluded / role-less employees have no gap profile).
  const where = await employeeScopeWhere(user);
  const [roster, bands, instruments, orderKeys] = await Promise.all([
    prisma.employee.findMany({
      where: { AND: [{ organisationId, active: true, excludedFromAssessment: false, jobRole: { not: null } }, where] },
      select: { id: true, fullName: true, department: true, businessUnit: true, jobRole: true, jobLevel: true, managerId: true },
      orderBy: { fullName: "asc" },
    }),
    prisma.jobLevelBand.findMany({ where: { organisationId }, orderBy: { rank: "asc" } }),
    getAllRoleInstruments(organisationId, DEFAULT_SHAPE),
    roleOrderKeys(organisationId),
  ]);
  const inScope = new Set(roster.map((e) => e.id));
  const all = await computeEmployeeGaps(organisationId, { anchor });
  const gaps = scopeKind === "org" ? all : all.filter((g) => inScope.has(g.employeeId));

  // Level bands: an employee's stored level may be the band code or its name.
  const bandByLevel = new Map<string, { code: string; label: string }>();
  bands.forEach((b) => { const v = { code: b.code, label: bandLabel(b.code, b.name) }; bandByLevel.set(b.code.toLowerCase(), v); bandByLevel.set(b.name.toLowerCase(), v); });

  // Framework: role → required level per item, and item metadata.
  const roleTitle = new Map<string, string>();
  const roleItems: GapData["roleItems"] = {};
  const itemMap = new Map<string, GapItemMeta>();
  for (const inst of instruments) {
    roleTitle.set(inst.roleTitle.toLowerCase(), inst.roleTitle);
    const req: Record<string, number> = {};
    inst.skills.forEach((s) => { req[s.skillId] = s.requiredLevel; if (!itemMap.has(s.skillId)) itemMap.set(s.skillId, { type: "skill", key: s.skillId, name: s.name, domain: s.domain, criticality: s.criticality }); });
    inst.competencies.forEach((c) => { req[c.competencyId] = c.requiredLevel; if (!itemMap.has(c.competencyId)) itemMap.set(c.competencyId, { type: "competency", key: c.competencyId, name: c.name, domain: null, criticality: c.criticality }); });
    roleItems[inst.roleTitle] = req;
  }

  const employees: GapEmployee[] = roster.map((e) => {
    const b = e.jobLevel ? bandByLevel.get(e.jobLevel.toLowerCase()) : undefined;
    return {
      id: e.id, name: e.fullName, dept: e.department ?? "—", bu: e.businessUnit,
      role: roleTitle.get((e.jobRole || "").toLowerCase()) ?? e.jobRole!,
      levelKey: b?.code ?? e.jobLevel ?? "—", levelLabel: b?.label ?? e.jobLevel ?? "—",
      hasManager: !!e.managerId,
    };
  });
  const empRole = new Map(employees.map((e) => [e.id, e.role]));

  const records: GapRecord[] = gaps.filter((g) => empRole.has(g.employeeId)).map((g) => ({
    e: g.employeeId, t: g.itemType, k: g.itemKey, req: g.required, self: g.self, mgr: g.manager, mgrO: g.managerOriginal,
    cur: Math.round(g.current * 100) / 100, gap: Math.round(g.gap * 100) / 100, cal: g.calibrated, low: g.lowConfidence,
  }));

  const [matrixSkills, matrixComps] = await Promise.all([roleItemMatrix(organisationId, "skill", gaps), roleItemMatrix(organisationId, "competency", gaps)]);

  // Confirmed focus-group themes (cohort-level, decision 2).
  const judged = await prisma.theme.findMany({ where: { organisationId, status: "confirmed", surveyRelation: { not: null } }, orderBy: { createdAt: "asc" } });
  const themeByItem: GapData["themeByItem"] = {};
  judged.forEach((t) => { if (t.linkedItemKey && !themeByItem[t.linkedItemKey]) themeByItem[t.linkedItemKey] = { name: t.name, direction: t.surveyRelation, rootCause: t.rootCause }; });
  const themes: GapTheme[] = judged.map((t) => {
    const netNew = t.linkedItemType === "net-new" || !t.linkedItemKey;
    return { name: t.name, item: netNew ? null : t.linkedItemName, itemKey: netNew ? null : t.linkedItemKey, direction: t.surveyRelation!, rootCause: t.rootCause };
  });

  // Level filter options: bands in rank order, then any unbanded stored level.
  const usedLevels = new Map(employees.map((e) => [e.levelKey, e.levelLabel]));
  const levels = [
    ...bands.filter((b) => usedLevels.has(b.code)).map((b) => ({ key: b.code, label: bandLabel(b.code, b.name) })),
    ...[...usedLevels].filter(([k]) => !bands.some((b) => b.code === k)).sort((a, b) => a[0].localeCompare(b[0])).map(([key, label]) => ({ key, label })),
  ];

  // Active data scope label (filters may narrow it further on the client).
  const t = await getT();
  let scopeLabel = t("Organisation");
  if (scopeKind === "department") scopeLabel = t("Department: {name}", { name: (await resolveEmployeeContext(user)).department ?? "—" });
  else if (scopeKind === "team") scopeLabel = t("Your team");
  else if (scopeKind === "own") scopeLabel = t("Your own record");

  return {
    anchor, orgAnchor, canSetAnchor: can(user.role, "org.setup", "F"),
    scope: { kind: scopeKind, label: scopeLabel },
    scale: PROFICIENCY_SCALE,
    employees, items: [...itemMap.values()].sort((a, b) => a.name.localeCompare(b.name)), roleItems,
    roles: sortRoles(Object.keys(roleItems), (r) => r, orderKeys),
    records, matrixSkills, matrixComps,
    departments: [...new Set(employees.map((e) => e.dept))].sort(),
    businessUnits: [...new Set(employees.map((e) => e.bu).filter((b): b is string => !!b))].sort(),
    levels, themes, themeByItem,
  };
}

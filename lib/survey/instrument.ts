// Survey instrument auto-build (BRD §6.4): each employee is asked only about the skills and
// competencies mapped to their role, on the seven-point (half-step) proficiency scale. Proficiency only.
// The shape — questions per skill and per competency — is set by the admin on the Survey
// (prototype v2.0); one instrument goes to both raters (self + line manager).
import "server-only";
import { prisma } from "@/lib/db/prisma";
import { critOf, DEFAULT_COMP_REQUIRED } from "@/lib/rules";
import { compStatements } from "@/lib/survey/questions";

// Defaults when no survey has been configured yet.
export const Q_PER_SKILL = 1;
export const Q_PER_COMP = 3; // behavioural statements, averaged into a level

export interface SurveyShape { qPerSkill: number; qPerComp: number }
export const DEFAULT_SHAPE: SurveyShape = { qPerSkill: Q_PER_SKILL, qPerComp: Q_PER_COMP };

/** `criticalityDefaulted` / `requiredDefaulted`: the value fell back to a default (flagged, decision 9). */
export interface InstrumentSkill { skillId: string; name: string; requiredLevel: number; domain: string | null; criticality: string; criticalityDefaulted: boolean }
export interface InstrumentComp { competencyId: string; name: string; requiredLevel: number; requiredDefaulted: boolean; criticality: string; statements: string[] }
export interface Instrument {
  roleId: string | null;
  roleTitle: string;
  roleType: string | null;
  qPerSkill: number;
  skills: InstrumentSkill[];
  competencies: InstrumentComp[];
}

/** The configured shape of the cycle's survey (defaults before one is configured). */
export async function getSurveyShape(organisationId: string): Promise<SurveyShape> {
  const s = await prisma.survey.findFirst({ where: { organisationId }, orderBy: { createdAt: "desc" }, select: { qPerSkill: true, qPerComp: true } });
  return s ? { qPerSkill: s.qPerSkill, qPerComp: s.qPerComp } : DEFAULT_SHAPE;
}

const roleInclude = {
  roleSkills: { include: { skill: { include: { domain: true } } } },
  roleCompetencies: { include: { competency: { include: { statements: { orderBy: { order: "asc" as const } } } } } },
};

type RoleWithItems = Awaited<ReturnType<typeof loadRoles>>[number];
function loadRoles(organisationId: string) {
  return prisma.role.findMany({ where: { organisationId }, include: roleInclude, orderBy: { title: "asc" } });
}

function toInstrument(role: RoleWithItems, shape: SurveyShape | null): Instrument {
  return {
    roleId: role.id,
    roleTitle: role.title,
    roleType: role.type,
    qPerSkill: shape?.qPerSkill ?? Q_PER_SKILL,
    skills: role.roleSkills
      .filter((rs) => !rs.skill.retired)
      .map((rs) => {
        const c = critOf(rs.skill.criticality, rs.skill.domain?.criticality);
        return { skillId: rs.skill.id, name: rs.skill.name, requiredLevel: rs.requiredLevel, domain: rs.skill.domain?.name ?? null, criticality: c.crit, criticalityDefaulted: c.defaulted };
      })
      .sort((a, b) => b.requiredLevel - a.requiredLevel),
    competencies: role.roleCompetencies
      .filter((rc) => !rc.competency.retired)
      .map((rc) => {
        const own = rc.competency.statements.map((s) => s.text);
        const req = rc.requiredLevel || rc.competency.requiredLevel || 0;
        return {
          competencyId: rc.competency.id, name: rc.competency.name,
          requiredLevel: req || DEFAULT_COMP_REQUIRED, requiredDefaulted: !req,
          criticality: rc.competency.criticality || "C2",
          statements: shape ? compStatements(rc.competency.name, own, shape.qPerComp) : own,
        };
      })
      .sort((a, b) => b.requiredLevel - a.requiredLevel),
  };
}

/**
 * Resolve the framework Role for a role title (case-insensitive) and return its items.
 * Pass a shape to size the statements to the survey's questions-per-competency.
 */
export async function getRoleInstrument(organisationId: string, roleTitle: string | null, shape: SurveyShape | null = null): Promise<Instrument> {
  roleTitle = roleTitle || "";
  const roles = await loadRoles(organisationId);
  const role = roles.find((r) => r.title.toLowerCase() === roleTitle!.trim().toLowerCase());
  if (!role) return { roleId: null, roleTitle, roleType: null, qPerSkill: shape?.qPerSkill ?? Q_PER_SKILL, skills: [], competencies: [] };
  return toInstrument(role, shape);
}

/** Every role's instrument in one query (configure screen preview). */
export async function getAllRoleInstruments(organisationId: string, shape: SurveyShape): Promise<Instrument[]> {
  return (await loadRoles(organisationId)).map((r) => toInstrument(r, shape));
}

export function questionCount(inst: Instrument, shape: SurveyShape = DEFAULT_SHAPE): number {
  return inst.skills.length * shape.qPerSkill + inst.competencies.length * shape.qPerComp;
}

/** Per-role question-count summary across the framework (for the configure screen). */
export async function roleQuestionSummary(organisationId: string, shape: SurveyShape = DEFAULT_SHAPE) {
  const roles = await prisma.role.findMany({
    where: { organisationId },
    include: { _count: { select: { roleSkills: true, roleCompetencies: true } } },
    orderBy: { title: "asc" },
  });
  return roles.map((r) => {
    const s = r._count.roleSkills, c = r._count.roleCompetencies;
    return { title: r.title, type: r.type, skills: s, comps: c, skillQ: s * shape.qPerSkill, compQ: c * shape.qPerComp, total: s * shape.qPerSkill + c * shape.qPerComp };
  });
}

/** Individual answers per skill (when the skill was asked more than once). */
export function skillAnswers(ratings: { itemType: string; itemKey: string; answersJson: string | null }[]): Record<string, number[]> {
  return itemAnswers(ratings, "skill");
}

/** Individual behavioural-statement scores per competency (1–4 each, v2.1). */
export function compAnswers(ratings: { itemType: string; itemKey: string; answersJson: string | null }[]): Record<string, number[]> {
  return itemAnswers(ratings, "competency");
}

/** Form header (BRD §6.4, v2.1): role · department · level · reporting manager (or "no manager"). */
export async function subjectMeta(employeeId: string): Promise<string> {
  const e = await prisma.employee.findUnique({ where: { id: employeeId }, include: { manager: { select: { fullName: true } } } });
  if (!e) return "";
  return [e.jobRole ?? "No role", e.department ?? "No department", e.jobLevel ?? "No level", e.manager ? `Reports to ${e.manager.fullName}` : "no manager"].join(" · ");
}

function itemAnswers(ratings: { itemType: string; itemKey: string; answersJson: string | null }[], type: string): Record<string, number[]> {
  const out: Record<string, number[]> = {};
  for (const r of ratings) {
    if (r.itemType !== type || !r.answersJson) continue;
    try { const a = JSON.parse(r.answersJson); if (Array.isArray(a)) out[r.itemKey] = a.map(Number); } catch { /* ignore */ }
  }
  return out;
}

// Survey instrument auto-build (BRD §6.4): each employee is asked only about the skills and
// competencies mapped to their role, on the 4-level proficiency scale. Proficiency only.
import "server-only";
import { prisma } from "@/lib/db/prisma";

export const Q_PER_SKILL = 1;
export const Q_PER_COMP = 3; // behavioural statements, averaged into a level

export interface InstrumentSkill { skillId: string; name: string; requiredLevel: number; domain: string | null; criticality: string }
export interface InstrumentComp { competencyId: string; name: string; requiredLevel: number; statements: string[] }
export interface Instrument {
  roleId: string | null;
  roleTitle: string;
  roleType: string | null;
  skills: InstrumentSkill[];
  competencies: InstrumentComp[];
}

/** Resolve the framework Role for a role title (case-insensitive) and return its items. */
export async function getRoleInstrument(organisationId: string, roleTitle: string): Promise<Instrument> {
  const roles = await prisma.role.findMany({
    where: { organisationId },
    include: {
      roleSkills: { include: { skill: { include: { domain: true } } } },
      roleCompetencies: { include: { competency: { include: { statements: { orderBy: { order: "asc" } } } } } },
    },
  });
  const role = roles.find((r) => r.title.toLowerCase() === roleTitle.trim().toLowerCase());
  if (!role) return { roleId: null, roleTitle, roleType: null, skills: [], competencies: [] };

  return {
    roleId: role.id,
    roleTitle: role.title,
    roleType: role.type,
    skills: role.roleSkills
      .filter((rs) => !rs.skill.retired)
      .map((rs) => ({ skillId: rs.skill.id, name: rs.skill.name, requiredLevel: rs.requiredLevel, domain: rs.skill.domain?.name ?? null, criticality: rs.skill.criticality }))
      .sort((a, b) => b.requiredLevel - a.requiredLevel),
    competencies: role.roleCompetencies
      .filter((rc) => !rc.competency.retired)
      .map((rc) => ({ competencyId: rc.competency.id, name: rc.competency.name, requiredLevel: rc.requiredLevel, statements: rc.competency.statements.map((s) => s.text) }))
      .sort((a, b) => b.requiredLevel - a.requiredLevel),
  };
}

export function questionCount(inst: Instrument): number {
  return inst.skills.length * Q_PER_SKILL + inst.competencies.length * Q_PER_COMP;
}

/** Per-role question-count summary across the framework (for the configure screen). */
export async function roleQuestionSummary(organisationId: string) {
  const roles = await prisma.role.findMany({
    where: { organisationId },
    include: { _count: { select: { roleSkills: true, roleCompetencies: true } } },
    orderBy: { title: "asc" },
  });
  return roles.map((r) => {
    const s = r._count.roleSkills, c = r._count.roleCompetencies;
    return { title: r.title, type: r.type, skills: s, comps: c, skillQ: s * Q_PER_SKILL, compQ: c * Q_PER_COMP, total: s * Q_PER_SKILL + c * Q_PER_COMP };
  });
}

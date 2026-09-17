// Build/merge the canonical framework (the reference spine) from AI-parsed JD + competency data.
// Writes into the current DRAFT framework version. Respects isModified (never overwrites a human
// edit). BRD §6.2/§6.3.
import "server-only";
import { prisma } from "@/lib/db/prisma";
import type { ParsedJD, ParsedCompetency } from "@/lib/ai/framework-parser";

export interface BuildStats {
  domains: number; skills: number; roles: number; roleSkills: number;
  competencies: number; roleCompetencies: number; flags: number;
}

/** Ensure there is a current draft framework version; return it. */
export async function ensureDraftVersion(organisationId: string) {
  const current = await prisma.frameworkVersion.findFirst({ where: { organisationId, current: true } });
  if (current && current.status === "draft") return current;
  // If current is locked (or none), create a new draft version.
  const count = await prisma.frameworkVersion.count({ where: { organisationId } });
  if (current) await prisma.frameworkVersion.update({ where: { id: current.id }, data: { current: false } });
  return prisma.frameworkVersion.create({
    data: { organisationId, version: `v${count + 1}`, status: "draft", current: true },
  });
}

export async function buildFrameworkFromParse(
  organisationId: string,
  jd: ParsedJD | null,
  comps: ParsedCompetency[] | null
): Promise<BuildStats> {
  await ensureDraftVersion(organisationId);
  const stats: BuildStats = { domains: 0, skills: 0, roles: 0, roleSkills: 0, competencies: 0, roleCompetencies: 0, flags: 0 };

  if (jd) {
    // Domains
    for (const d of jd.domains) {
      await prisma.domain.upsert({
        where: { organisationId_name: { organisationId, name: d.name } },
        update: { knowledgeArea: d.knowledgeArea ?? undefined, criticality: d.criticality ?? undefined },
        create: { organisationId, name: d.name, knowledgeArea: d.knowledgeArea, criticality: d.criticality },
      });
      stats.domains++;
    }
    const domainByName = new Map(
      (await prisma.domain.findMany({ where: { organisationId } })).map((d) => [d.name, d])
    );

    // Skills (canonical) — compute typicalRequired + sourceRoles across roles.
    const skillAgg = new Map<string, { domain: string | null; levels: number[] }>();
    jd.roles.forEach((r) =>
      r.skills.forEach((s) => {
        const cur = skillAgg.get(s.name) || { domain: s.domain, levels: [] };
        cur.levels.push(s.requiredLevel);
        if (!cur.domain && s.domain) cur.domain = s.domain;
        skillAgg.set(s.name, cur);
      })
    );
    for (const [name, agg] of skillAgg) {
      const dom = agg.domain ? domainByName.get(agg.domain) : undefined;
      const typical = Math.max(...agg.levels);
      const crit = dom?.criticality || "C2";
      const existing = await prisma.skill.findUnique({ where: { organisationId_name: { organisationId, name } } });
      if (existing?.isModified) { stats.skills++; continue; } // protect human edits
      await prisma.skill.upsert({
        where: { organisationId_name: { organisationId, name } },
        update: { domainId: dom?.id ?? existing?.domainId ?? null, typicalRequired: typical, sourceRoles: agg.levels.length, criticality: existing?.criticality || crit },
        create: { organisationId, name, domainId: dom?.id ?? null, typicalRequired: typical, sourceRoles: agg.levels.length, criticality: crit },
      });
      stats.skills++;
    }
    const skillByName = new Map((await prisma.skill.findMany({ where: { organisationId } })).map((s) => [s.name, s]));

    // Roles + RoleSkills + (role) competencies
    for (const r of jd.roles) {
      const role = await prisma.role.upsert({
        where: { organisationId_title: { organisationId, title: r.title } },
        update: { department: r.department ?? undefined, jobLevel: r.jobLevel ?? undefined, type: r.type ?? undefined },
        create: { organisationId, title: r.title, department: r.department, jobLevel: r.jobLevel, type: r.type },
      });
      stats.roles++;
      for (const s of r.skills) {
        const skill = skillByName.get(s.name);
        if (!skill) continue;
        const existing = await prisma.roleSkill.findUnique({ where: { roleId_skillId: { roleId: role.id, skillId: skill.id } } });
        if (existing?.isModified) continue;
        await prisma.roleSkill.upsert({
          where: { roleId_skillId: { roleId: role.id, skillId: skill.id } },
          update: { requiredLevel: s.requiredLevel },
          create: { roleId: role.id, skillId: skill.id, requiredLevel: s.requiredLevel },
        });
        stats.roleSkills++;
      }
      // Role competency links resolved after competencies exist (below).
      (r as ParsedJD["roles"][number] & { _pendingComps?: { name: string; requiredLevel: number }[] })._pendingComps = r.competencies;
    }
  }

  // Competencies (from framework file) + any role-competency links from JD.
  if (comps && comps.length) {
    for (const c of comps) {
      const existing = await prisma.competency.findUnique({ where: { organisationId_name: { organisationId, name: c.name } } });
      const comp = existing?.isModified
        ? existing
        : await prisma.competency.upsert({
            where: { organisationId_name: { organisationId, name: c.name } },
            update: { definition: c.definition ?? undefined, category: c.category ?? undefined, requiredLevel: c.requiredLevel },
            create: { organisationId, name: c.name, definition: c.definition, category: c.category, requiredLevel: c.requiredLevel },
          });
      // Replace statements.
      if (!existing?.isModified) {
        await prisma.competencyStatement.deleteMany({ where: { competencyId: comp.id } });
        if (c.statements.length) {
          await prisma.competencyStatement.createMany({ data: c.statements.map((t, i) => ({ competencyId: comp.id, order: i, text: t })) });
        }
      }
      stats.competencies++;
    }
  }

  // Role-competency links from JD (now that competencies exist).
  if (jd) {
    const compByName = new Map((await prisma.competency.findMany({ where: { organisationId } })).map((c) => [c.name.toLowerCase(), c]));
    for (const r of jd.roles) {
      const role = await prisma.role.findUnique({ where: { organisationId_title: { organisationId, title: r.title } } });
      if (!role) continue;
      for (const rc of r.competencies) {
        const comp = compByName.get(rc.name.toLowerCase());
        if (!comp) continue;
        await prisma.roleCompetency.upsert({
          where: { roleId_competencyId: { roleId: role.id, competencyId: comp.id } },
          update: { requiredLevel: rc.requiredLevel },
          create: { roleId: role.id, competencyId: comp.id, requiredLevel: rc.requiredLevel },
        });
        stats.roleCompetencies++;
      }
    }
  }

  // Flags
  if (jd?.flags?.length) {
    for (const f of jd.flags) {
      await prisma.flagQueueItem.create({
        data: { organisationId, item: f.item, issue: f.issue, kind: f.kind, optionsJson: JSON.stringify(f.options || []) },
      });
      stats.flags++;
    }
  }

  return stats;
}

// Flag-resolution queue (BRD v2.1 §6.3): each resolution is actually applied to the Draft spine.
//  New skill — add as new / map to an existing skill / ignore
//  Probable alias — merge into the existing skill / keep separate
//  Missing required level — set L1–L4 (creates the role mapping at that level)
//  Skill-vs-competency overlap — keep as a skill / fold into the competency
//  Missing definition — add the competency definition
import "server-only";
import { prisma } from "@/lib/db/prisma";
import { critFromRequired } from "@/lib/rules";
import { mergeSkillInto, refreshSkillAggregate, readProvenance } from "@/lib/framework/build";
import { canonKey, FLAG_OPTIONS, placeholderStatement } from "@/lib/framework/tables";
import { tx } from "@/lib/i18n/config";

export class FlagError extends Error {}

type Payload = { itemType?: "skill" | "competency"; skillId?: string | null; competencyId?: string | null; roleId?: string; role?: string; targetSkillId?: string; target?: string };

export interface ResolveInput { resolution: string; targetSkillId?: string; value?: string; actorName: string }

/** Apply a resolution; returns the decision text recorded on the flag. */
export async function applyFlagResolution(flagId: string, organisationId: string, input: ResolveInput): Promise<{ decision: string; flag: { id: string; item: string; kind: string } }> {
  const flag = await prisma.flagQueueItem.findFirst({ where: { id: flagId, organisationId } });
  if (!flag) throw new FlagError(tx("Flag not found"));
  if (flag.status !== "open") throw new FlagError(tx("This flag is already resolved"));
  const options = FLAG_OPTIONS[flag.kind] || [];
  if (!options.includes(input.resolution)) throw new FlagError(`Choose one of: ${options.join(", ")}`);
  let p: Payload = {};
  try { p = flag.payloadJson ? JSON.parse(flag.payloadJson) : {}; } catch { p = {}; }
  // AI flags may not carry a skill id — locate it by name.
  if (!p.skillId && (flag.kind === "new" || flag.kind === "alias" || flag.kind === "vs")) {
    const quoted = flag.item.match(/['"‘“]([^'"’”]+)['"’”]/)?.[1] || flag.item;
    const all = await prisma.skill.findMany({ where: { organisationId, retired: false }, select: { id: true, name: true } });
    p.skillId = all.find((s) => canonKey(s.name) === canonKey(quoted))?.id ?? null;
  }
  let decision = input.resolution;
  // A merged / removed skill must not leave other open flags pointing at it.
  let retarget: { from: string; to: string | null } | null = null;

  switch (flag.kind) {
    case "new": {
      if (input.resolution === "Add as new") {
        if (p.skillId) {
          const s = await prisma.skill.findUnique({ where: { id: p.skillId } });
          if (s) await prisma.skill.update({ where: { id: s.id }, data: { confirmed: true, provenanceJson: JSON.stringify({ ...readProvenance(s.provenanceJson), confirmedBy: input.actorName }) } });
        }
      } else if (input.resolution === "Map to existing") {
        if (!input.targetSkillId) throw new FlagError(tx("Choose the existing skill to map to"));
        const target = await prisma.skill.findFirst({ where: { id: input.targetSkillId, organisationId } });
        if (!target) throw new FlagError(tx("Skill not found"));
        if (p.skillId) { await mergeSkillInto(p.skillId, target.id); retarget = { from: p.skillId, to: target.id }; }
        decision = `Mapped to "${target.name}"`;
      } else if (p.skillId) {
        // Ignore: the proposed skill is dropped from the Draft spine.
        await prisma.skill.delete({ where: { id: p.skillId } }).catch(() => null);
        retarget = { from: p.skillId, to: null };
      }
      break;
    }
    case "alias": {
      if (input.resolution === "Merge into existing") {
        const targetId = input.targetSkillId || p.targetSkillId;
        if (!targetId) throw new FlagError(tx("Choose the existing skill to merge into"));
        const target = await prisma.skill.findFirst({ where: { id: targetId, organisationId } });
        if (!target) throw new FlagError(tx("Skill not found"));
        if (p.skillId) { await mergeSkillInto(p.skillId, target.id); retarget = { from: p.skillId, to: target.id }; }
        decision = `Merged into "${target.name}"`;
      }
      break;
    }
    case "level": {
      const level = Number(input.resolution.replace(/\D/g, ""));
      if (!(level >= 1 && level <= 4)) throw new FlagError(tx("Set a level from L1 to L4"));
      if (p.itemType === "competency" && p.competencyId && p.roleId) {
        await prisma.roleCompetency.upsert({
          where: { roleId_competencyId: { roleId: p.roleId, competencyId: p.competencyId } },
          update: { requiredLevel: level }, create: { roleId: p.roleId, competencyId: p.competencyId, requiredLevel: level },
        });
        const levels = (await prisma.roleCompetency.findMany({ where: { competencyId: p.competencyId }, select: { requiredLevel: true } })).map((x) => x.requiredLevel);
        await prisma.competency.update({ where: { id: p.competencyId }, data: { requiredLevel: Math.max(...levels) } });
      } else if (p.skillId && p.roleId) {
        await prisma.roleSkill.upsert({
          where: { roleId_skillId: { roleId: p.roleId, skillId: p.skillId } },
          update: { requiredLevel: level }, create: { roleId: p.roleId, skillId: p.skillId, requiredLevel: level },
        });
        const s = await refreshSkillAggregate(p.skillId);
        // A skill whose only levels were missing had no initial criticality — derive it now.
        if (!s.criticality && !s.isModified) await prisma.skill.update({ where: { id: s.id }, data: { criticality: critFromRequired(s.typicalRequired) } });
      }
      decision = `Set L${level}${p.role ? ` for ${p.role}` : ""}`;
      break;
    }
    case "vs": {
      if (input.resolution === "Keep as skill") {
        // The duplicate competency entry (if any) leaves the spine.
        if (p.competencyId) {
          await prisma.roleCompetency.deleteMany({ where: { competencyId: p.competencyId } });
          await prisma.competency.update({ where: { id: p.competencyId }, data: { retired: true, retiredReason: "Kept as a skill (skill-vs-competency overlap)", retiredByName: input.actorName, retiredAt: new Date() } }).catch(() => null);
        }
      } else if (p.skillId) {
        // Fold into the competency: the skill's role links become competency links.
        const skill = await prisma.skill.findUnique({ where: { id: p.skillId }, include: { roleSkills: true } });
        if (skill) {
          let compId = p.competencyId || null;
          if (!compId) {
            const existing = await prisma.competency.findFirst({ where: { organisationId, name: { equals: skill.name, mode: "insensitive" } } });
            compId = existing?.id ?? (await prisma.competency.create({
              data: {
                organisationId, name: skill.name, requiredLevel: skill.typicalRequired ?? 3, criticality: skill.criticality || "C2", definitionMissing: true,
                definition: null,
                statements: { create: [0, 1, 2].map((i) => ({ order: i, text: placeholderStatement(i + 1), placeholder: true })) },
              },
            })).id;
          }
          for (const rs of skill.roleSkills) {
            const cur = await prisma.roleCompetency.findUnique({ where: { roleId_competencyId: { roleId: rs.roleId, competencyId: compId } } });
            if (!cur) await prisma.roleCompetency.create({ data: { roleId: rs.roleId, competencyId: compId, requiredLevel: rs.requiredLevel } });
            else if (rs.requiredLevel > cur.requiredLevel) await prisma.roleCompetency.update({ where: { id: cur.id }, data: { requiredLevel: rs.requiredLevel } });
          }
          await prisma.competency.update({ where: { id: compId }, data: { retired: false } });
          await prisma.skill.delete({ where: { id: skill.id } });
          retarget = { from: skill.id, to: null };
        }
      }
      break;
    }
    case "definition": {
      const text = (input.value || "").trim();
      if (!text) throw new FlagError(tx("Enter the competency definition"));
      if (p.competencyId) await prisma.competency.update({ where: { id: p.competencyId }, data: { definition: text, definitionMissing: false, isModified: true } });
      decision = "Definition added";
      break;
    }
  }

  await prisma.flagQueueItem.update({
    where: { id: flag.id },
    data: { status: "resolved", resolution: decision, resolvedByName: input.actorName, resolvedAt: new Date() },
  });
  if (retarget) {
    const others = await prisma.flagQueueItem.findMany({ where: { organisationId, status: "open", payloadJson: { contains: retarget.from } } });
    for (const o of others) {
      if (retarget.to) {
        await prisma.flagQueueItem.update({ where: { id: o.id }, data: { payloadJson: (o.payloadJson || "").split(retarget.from).join(retarget.to) } });
      } else {
        await prisma.flagQueueItem.update({ where: { id: o.id }, data: { status: "resolved", resolution: `Skill removed (${decision})`, resolvedByName: input.actorName, resolvedAt: new Date() } });
      }
    }
  }
  return { decision, flag: { id: flag.id, item: flag.item, kind: flag.kind } };
}

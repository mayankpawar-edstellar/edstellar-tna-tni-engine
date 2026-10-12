import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db/prisma";
import { requireApiUser, handle } from "@/lib/api";
import { assertCan } from "@/lib/auth/scope";
import { getActiveOrg } from "@/lib/org";
import { logActivity } from "@/lib/activity";
import { ensureDraftVersion, bumpDraftVersion } from "@/lib/framework/build";
import type { SessionUser } from "@/lib/auth/session";

// All framework authoring (add/retire skills & competencies, domain taxonomy, file-into-domain)
// plus the HR Head governance edits (prototype v2.0): criticality, framework / per-role required
// level, and delete (cascades out of every role's survey). Draft-gated (BRD §11.5): unavailable
// once the framework is locked. Every change to the spine bumps the draft version minor
// (v1 → v1.1 → v1.2) and is audited; domain-taxonomy housekeeping does not version.
const schema = z.object({ action: z.string(), payload: z.record(z.string(), z.any()).optional() }).passthrough();

async function assertDraft(organisationId: string) {
  const v = await prisma.frameworkVersion.findFirst({ where: { organisationId, current: true } });
  if (v && v.status === "locked") {
    throw Object.assign(new Error("Framework is locked. Routine authoring is Draft-only (BRD §11.5)."), { httpStatus: 409 });
  }
  return ensureDraftVersion(organisationId);
}

export async function POST(req: Request) {
  return handle(async () => {
    const user = await requireApiUser();
    assertCan(user, "framework.authoring", "E");
    const org = await getActiveOrg();
    if (!org) return NextResponse.json({ error: "Complete organisation setup first." }, { status: 400 });

    const parsed = schema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: "Invalid request" }, { status: 400 });
    const { action } = parsed.data;
    const p = (parsed.data.payload || {}) as Record<string, unknown>;

    try {
      await assertDraft(org.id);
    } catch (e) {
      const err = e as { message: string; httpStatus?: number };
      return NextResponse.json({ error: err.message }, { status: err.httpStatus || 409 });
    }

    const S = (k: string) => (typeof p[k] === "string" ? (p[k] as string) : "");
    const N = (k: string, d = 3) => (Number.isFinite(Number(p[k])) ? Number(p[k]) : d);
    const LVL = (k: string) => Math.max(1, Math.min(4, Math.round(N(k))));
    const CRIT = (k: string) => (/^C[1-4]$/.test(S(k)) ? S(k) : null);
    // Version + audit for a change to the spine.
    const versioned = async (action: string, entityType: string, entityId: string) => {
      const v = await bumpDraftVersion(org.id);
      await log(user, `${action} (${v})`, entityType, entityId);
      return v;
    };

    switch (action) {
      case "addSkill": {
        if (!S("name")) return bad("Skill name required");
        let domainId: string | null = null;
        if (S("domain")) {
          const dom = await prisma.domain.upsert({
            where: { organisationId_name: { organisationId: org.id, name: S("domain") } },
            update: {}, create: { organisationId: org.id, name: S("domain") },
          });
          domainId = dom.id;
        }
        const skill = await prisma.skill.upsert({
          where: { organisationId_name: { organisationId: org.id, name: S("name") } },
          update: { manuallyAdded: true, retired: false, isModified: true, domainId, criticality: S("criticality") || "C2", typicalRequired: LVL("requiredLevel") },
          create: { organisationId: org.id, name: S("name"), domainId, manuallyAdded: true, isModified: true, criticality: S("criticality") || "C2", typicalRequired: LVL("requiredLevel") },
        });
        const version = await versioned(`Added skill "${skill.name}"`, "Skill", skill.id);
        return NextResponse.json({ ok: true, id: skill.id, version });
      }
      case "retireSkill": {
        const skill = await prisma.skill.update({ where: { id: S("skillId") }, data: { retired: true } });
        const version = await versioned(`Retired skill "${skill.name}"`, "Skill", skill.id);
        return NextResponse.json({ ok: true, version });
      }
      case "addCompetency": {
        if (!S("name")) return bad("Competency name required");
        const comp = await prisma.competency.upsert({
          where: { organisationId_name: { organisationId: org.id, name: S("name") } },
          update: { manuallyAdded: true, retired: false, isModified: true, criticality: S("criticality") || "C2", requiredLevel: LVL("requiredLevel") },
          create: { organisationId: org.id, name: S("name"), manuallyAdded: true, isModified: true, criticality: S("criticality") || "C2", requiredLevel: LVL("requiredLevel"), definition: S("definition") || null, category: S("category") || null },
        });
        const statements = Array.isArray(p.statements) ? (p.statements as string[]).filter(Boolean) : [];
        if (statements.length) {
          await prisma.competencyStatement.deleteMany({ where: { competencyId: comp.id } });
          await prisma.competencyStatement.createMany({ data: statements.map((t, i) => ({ competencyId: comp.id, order: i, text: t })) });
        }
        const version = await versioned(`Added competency "${comp.name}"`, "Competency", comp.id);
        return NextResponse.json({ ok: true, id: comp.id, version });
      }
      case "retireCompetency": {
        const comp = await prisma.competency.update({ where: { id: S("competencyId") }, data: { retired: true } });
        const version = await versioned(`Retired competency "${comp.name}"`, "Competency", comp.id);
        return NextResponse.json({ ok: true, version });
      }
      // ---- HR Head governance edits (prototype v2.0) ----
      case "setSkillCriticality": {
        const crit = CRIT("criticality");
        if (!crit) return bad("Criticality must be C1–C4");
        const skill = await prisma.skill.update({ where: { id: S("skillId") }, data: { criticality: crit, isModified: true } });
        const version = await versioned(`Set ${skill.name} criticality to ${crit}`, "Skill", skill.id);
        return NextResponse.json({ ok: true, version });
      }
      case "setSkillRequiredLevel": {
        // Framework-level required level: the typical (max) level; any role requiring more is capped.
        const level = LVL("requiredLevel");
        const skill = await prisma.skill.update({ where: { id: S("skillId") }, data: { typicalRequired: level, isModified: true } });
        await prisma.roleSkill.updateMany({ where: { skillId: skill.id, requiredLevel: { gt: level } }, data: { requiredLevel: level, isModified: true } });
        const version = await versioned(`Set ${skill.name} required level to L${level}`, "Skill", skill.id);
        return NextResponse.json({ ok: true, version });
      }
      case "setRoleSkillLevel": {
        const level = LVL("requiredLevel");
        const rs = await prisma.roleSkill.findFirst({ where: { skillId: S("skillId"), role: { organisationId: org.id, title: S("role") } }, include: { role: true, skill: true } });
        if (!rs) return bad("That role doesn't require this skill");
        await prisma.roleSkill.update({ where: { id: rs.id }, data: { requiredLevel: level, isModified: true } });
        // Keep the skill's typical (max) level in step with its role mappings.
        const all = await prisma.roleSkill.findMany({ where: { skillId: rs.skillId }, select: { requiredLevel: true } });
        await prisma.skill.update({ where: { id: rs.skillId }, data: { typicalRequired: Math.max(...all.map((x) => x.requiredLevel)), isModified: true } });
        const version = await versioned(`Set ${rs.skill.name} required level to L${level} for ${rs.role.title}`, "Skill", rs.skillId);
        return NextResponse.json({ ok: true, version });
      }
      case "deleteSkill": {
        // Delete cascades: retire + remove every role mapping so it drops out of every role's survey.
        const skill = await prisma.skill.update({ where: { id: S("skillId") }, data: { retired: true, isModified: true } });
        const removed = await prisma.roleSkill.deleteMany({ where: { skillId: skill.id } });
        const version = await versioned(`Deleted skill "${skill.name}" — removed from the framework and ${removed.count} role survey${removed.count === 1 ? "" : "s"}`, "Skill", skill.id);
        return NextResponse.json({ ok: true, version });
      }
      case "setCompCriticality": {
        const crit = CRIT("criticality");
        if (!crit) return bad("Criticality must be C1–C4");
        const comp = await prisma.competency.update({ where: { id: S("competencyId") }, data: { criticality: crit, isModified: true } });
        const version = await versioned(`Set ${comp.name} criticality to ${crit}`, "Competency", comp.id);
        return NextResponse.json({ ok: true, version });
      }
      case "setCompLevel": {
        const level = LVL("requiredLevel");
        const comp = await prisma.competency.update({ where: { id: S("competencyId") }, data: { requiredLevel: level, isModified: true } });
        const version = await versioned(`Set ${comp.name} required level to L${level}`, "Competency", comp.id);
        return NextResponse.json({ ok: true, version });
      }
      case "deleteCompetency": {
        const comp = await prisma.competency.update({ where: { id: S("competencyId") }, data: { retired: true, isModified: true } });
        const removed = await prisma.roleCompetency.deleteMany({ where: { competencyId: comp.id } });
        const version = await versioned(`Deleted competency "${comp.name}" — removed from the framework and ${removed.count} role survey${removed.count === 1 ? "" : "s"}`, "Competency", comp.id);
        return NextResponse.json({ ok: true, version });
      }
      case "addDomain": {
        if (!S("name")) return bad("Domain name required");
        const dom = await prisma.domain.upsert({
          where: { organisationId_name: { organisationId: org.id, name: S("name") } },
          update: { knowledgeArea: S("knowledgeArea") || undefined },
          create: { organisationId: org.id, name: S("name"), knowledgeArea: S("knowledgeArea") || null },
        });
        await log(user, `Added domain "${dom.name}"`, "Domain", dom.id);
        return NextResponse.json({ ok: true, id: dom.id });
      }
      case "renameDomain": {
        const dom = await prisma.domain.update({ where: { id: S("domainId") }, data: { name: S("name") } });
        await log(user, `Renamed domain to "${dom.name}"`, "Domain", dom.id);
        return NextResponse.json({ ok: true });
      }
      case "setDomainKA": {
        const dom = await prisma.domain.update({ where: { id: S("domainId") }, data: { knowledgeArea: S("knowledgeArea") } });
        return NextResponse.json({ ok: true, id: dom.id });
      }
      case "removeDomain": {
        const count = await prisma.skill.count({ where: { domainId: S("domainId"), retired: false } });
        if (count > 0) return bad("Empty the domain before removing it.");
        await prisma.domain.delete({ where: { id: S("domainId") } });
        await log(user, `Removed empty domain`, "Domain", S("domainId"));
        return NextResponse.json({ ok: true });
      }
      case "fileSkill": {
        const skill = await prisma.skill.update({ where: { id: S("skillId") }, data: { domainId: S("domainId") } });
        await log(user, `Filed skill "${skill.name}" into a domain`, "Skill", skill.id);
        return NextResponse.json({ ok: true });
      }
      default:
        return bad("Unknown action");
    }
  });
}

function bad(msg: string) {
  return NextResponse.json({ error: msg }, { status: 400 });
}
async function log(user: SessionUser, action: string, entityType: string, entityId: string) {
  await logActivity({ actor: user, category: "Framework", action, entityType, entityId });
}

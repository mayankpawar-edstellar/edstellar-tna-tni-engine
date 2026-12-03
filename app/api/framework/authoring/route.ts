import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db/prisma";
import { requireApiUser, handle } from "@/lib/api";
import { assertCan } from "@/lib/auth/scope";
import { getActiveOrg } from "@/lib/org";
import { logActivity } from "@/lib/activity";
import { ensureDraftVersion, refreshSkillAggregate, readProvenance } from "@/lib/framework/build";
import { UNCATEGORISED, PLACEHOLDER_DEFINITION, placeholderStatement } from "@/lib/framework/tables";
import { getT } from "@/lib/i18n/server";

// Framework authoring and taxonomy (BRD v2.1 §6.2) plus the HR Head governance edits. Draft-gated
// (BRD §11.5 — unavailable once locked) and every change is written to the Activity Log with
// before / after. Validation: names trimmed and non-blank; domain names unique ("That domain already
// exists" / "A domain called <name> already exists"); a skill name unique within its domain
// ("That skill already exists in <domain>"); competency names unique ("That competency already
// exists"); a non-empty domain can't be removed ("Move its skills out first — a domain must be
// empty to remove"). A failed validation changes nothing.
const schema = z.object({ action: z.string(), payload: z.record(z.string(), z.any()).optional() }).passthrough();

export async function POST(req: Request) {
  const t = await getT();
  return handle(async () => {
    const user = await requireApiUser();
    assertCan(user, "framework.authoring", "E");
    const org = await getActiveOrg();
    if (!org) return NextResponse.json({ error: t("Complete organisation setup first.") }, { status: 400 });

    const parsed = schema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: t("Invalid request") }, { status: 400 });
    const { action } = parsed.data;
    const p = (parsed.data.payload || {}) as Record<string, unknown>;

    const current = await prisma.frameworkVersion.findFirst({ where: { organisationId: org.id, current: true } });
    if (current?.status === "locked") {
      return NextResponse.json({ error: t("The framework is locked. Unlock & new version to edit — routine authoring is Draft-only (BRD §11.5).") }, { status: 409 });
    }
    const version = (await ensureDraftVersion(org.id)).version;

    const S = (k: string) => (typeof p[k] === "string" ? (p[k] as string).trim() : "");
    const N = (k: string, d = 3) => (Number.isFinite(Number(p[k])) && p[k] !== "" && p[k] != null ? Number(p[k]) : d);
    const LVL = (k: string) => Math.max(1, Math.min(4, Math.round(N(k)))); // forms default to L3
    const CRIT = (k: string) => (/^C[1-4]$/.test(S(k)) ? S(k) : null);
    const log = (a: string, entityType: string, entityId: string, before?: unknown, after?: unknown, reason?: string) =>
      logActivity({ actor: user, category: "Framework", action: a, entityType, entityId, before, after, reason });
    const orgSkill = (id: string) => prisma.skill.findFirst({ where: { id, organisationId: org.id }, include: { domain: true } });
    const orgComp = (id: string) => prisma.competency.findFirst({ where: { id, organisationId: org.id } });
    const orgDomain = (id: string) => prisma.domain.findFirst({ where: { id, organisationId: org.id } });
    const domainNamed = (name: string) => prisma.domain.findFirst({ where: { organisationId: org.id, name: { equals: name, mode: "insensitive" } } });

    switch (action) {
      // ------------------------------------------------------------------ skills
      case "addSkill": {
        const name = S("name");
        if (!name) return bad(t("Enter a skill name"));
        const dom = S("domainId") ? await orgDomain(S("domainId")) : S("domain") ? await domainNamed(S("domain")) : null;
        if (!dom) return bad(t("Choose a domain"));
        const existing = await prisma.skill.findFirst({ where: { organisationId: org.id, name: { equals: name, mode: "insensitive" } }, include: { domain: true } });
        // Skill names are unique within a domain (and, in storage, across the organisation).
        if (existing && !existing.retired) return bad(t("That skill already exists in {value}", { value: existing.domain?.name ?? UNCATEGORISED }));
        const crit = CRIT("criticality") ?? "C2", level = LVL("requiredLevel");
        const data = {
          domainId: dom.id, criticality: crit, typicalRequired: level, manuallyAdded: true, confirmed: true, isModified: true, addedInVersion: version,
          retired: false, retiredReason: null, retiredByName: null, retiredAt: null,
          provenanceJson: JSON.stringify({ source: "Added manually", sourceJds: [], confirmedBy: user.name }),
        };
        const skill = existing
          ? await prisma.skill.update({ where: { id: existing.id }, data })
          : await prisma.skill.create({ data: { organisationId: org.id, name, ...data } });
        await log(`${existing ? "Reinstated" : "Added"} skill "${skill.name}" in ${dom.name} (manually added)`, "Skill", skill.id, existing ? { retired: true } : undefined, { name: skill.name, domain: dom.name, requiredLevel: level, criticality: crit });
        return NextResponse.json({ ok: true, id: skill.id });
      }
      case "fileSkill": {
        // Filing keeps the parsed level and JD provenance; a filed skill is NOT manually added (decision 13).
        const skill = await orgSkill(S("skillId"));
        const dom = await orgDomain(S("domainId"));
        if (!skill || !dom) return bad(t("Choose a domain"));
        await prisma.skill.update({ where: { id: skill.id }, data: { domainId: dom.id } });
        await log(`Filed skill "${skill.name}" into ${dom.name}`, "Skill", skill.id, { domain: skill.domain?.name ?? UNCATEGORISED }, { domain: dom.name });
        return NextResponse.json({ ok: true });
      }
      case "retireSkill": {
        const reason = S("reason");
        if (!reason) return bad(t("Give a reason for retiring this skill"));
        const skill = await orgSkill(S("skillId"));
        if (!skill) return bad(t("Skill not found"));
        await prisma.skill.update({
          where: { id: skill.id },
          data: { retired: true, retiredReason: reason, retiredByName: user.name, retiredAt: new Date(), provenanceJson: JSON.stringify({ ...readProvenance(skill.provenanceJson), retiredDomain: skill.domain?.name }) },
        });
        await log(`Retired skill "${skill.name}" (${skill.domain?.name ?? UNCATEGORISED})`, "Skill", skill.id, { retired: false }, { retired: true, domain: skill.domain?.name, reason }, reason);
        return NextResponse.json({ ok: true });
      }
      case "setSkillCriticality": {
        // "inherit" clears the skill's own value → domain default → C2.
        const crit = S("criticality") === "inherit" ? null : CRIT("criticality");
        if (crit === null && S("criticality") !== "inherit") return bad(t("Criticality must be C1–C4"));
        const skill = await orgSkill(S("skillId"));
        if (!skill) return bad(t("Skill not found"));
        await prisma.skill.update({ where: { id: skill.id }, data: { criticality: crit, isModified: true } });
        await log(`Set ${skill.name} criticality to ${crit ?? "the domain default"}`, "Skill", skill.id, { criticality: skill.criticality }, { criticality: crit });
        return NextResponse.json({ ok: true });
      }
      case "setSkillRequiredLevel": {
        // Framework-level required level: the typical (highest) level; any role requiring more is capped.
        const level = LVL("requiredLevel");
        const skill = await orgSkill(S("skillId"));
        if (!skill) return bad(t("Skill not found"));
        await prisma.skill.update({ where: { id: skill.id }, data: { typicalRequired: level, isModified: true } });
        await prisma.roleSkill.updateMany({ where: { skillId: skill.id, requiredLevel: { gt: level } }, data: { requiredLevel: level, isModified: true } });
        await log(`Set ${skill.name} required level to L${level}`, "Skill", skill.id, { requiredLevel: skill.typicalRequired }, { requiredLevel: level });
        return NextResponse.json({ ok: true });
      }
      case "setRoleSkillLevel": {
        const level = LVL("requiredLevel");
        const rs = await prisma.roleSkill.findFirst({ where: { skillId: S("skillId"), role: { organisationId: org.id, title: S("role") } }, include: { role: true, skill: true } });
        if (!rs) return bad(t("That role doesn't require this skill"));
        await prisma.roleSkill.update({ where: { id: rs.id }, data: { requiredLevel: level, isModified: true } });
        await refreshSkillAggregate(rs.skillId);
        await prisma.skill.update({ where: { id: rs.skillId }, data: { isModified: true } });
        await log(`Set ${rs.skill.name} required level for ${rs.role.title} to L${level}`, "Skill", rs.skillId, { requiredLevel: rs.requiredLevel }, { requiredLevel: level });
        return NextResponse.json({ ok: true });
      }
      case "addRoleSkill": {
        const level = LVL("requiredLevel");
        const skill = await orgSkill(S("skillId"));
        const role = await prisma.role.findFirst({ where: { id: S("roleId"), organisationId: org.id } });
        if (!skill || !role) return bad(t("Choose a role"));
        if (await prisma.roleSkill.findUnique({ where: { roleId_skillId: { roleId: role.id, skillId: skill.id } } })) return bad(t("{title} already requires {name}", { title: role.title, name: skill.name }));
        await prisma.roleSkill.create({ data: { roleId: role.id, skillId: skill.id, requiredLevel: level, isModified: true } });
        await refreshSkillAggregate(skill.id);
        await log(`Mapped ${skill.name} to ${role.title} at L${level}`, "Skill", skill.id, undefined, { role: role.title, requiredLevel: level });
        return NextResponse.json({ ok: true });
      }
      case "deleteSkill": {
        // Delete cascades: retire + remove every role mapping so it drops out of every role's survey.
        const skill = await orgSkill(S("skillId"));
        if (!skill) return bad(t("Skill not found"));
        await prisma.skill.update({ where: { id: skill.id }, data: { retired: true, retiredReason: S("reason") || "Deleted — removed from every role", retiredByName: user.name, retiredAt: new Date(), isModified: true } });
        const removed = await prisma.roleSkill.deleteMany({ where: { skillId: skill.id } });
        await log(`Deleted skill "${skill.name}" — removed from the framework and ${removed.count} role survey${removed.count === 1 ? "" : "s"}`, "Skill", skill.id, { retired: false, roles: removed.count }, { retired: true });
        return NextResponse.json({ ok: true });
      }

      // ------------------------------------------------------------------ competencies
      case "addCompetency": {
        const name = S("name");
        if (!name) return bad(t("Enter a competency name"));
        const existing = await prisma.competency.findFirst({ where: { organisationId: org.id, name: { equals: name, mode: "insensitive" } } });
        if (existing && !existing.retired) return bad(t("That competency already exists"));
        const level = LVL("requiredLevel"), crit = CRIT("criticality") ?? "C2";
        // Exactly three behavioural statements; blanks are stored as placeholders (block lock).
        const given = Array.isArray(p.statements) ? (p.statements as unknown[]).map((x) => String(x ?? "").trim()) : [];
        const statements = [0, 1, 2].map((i) => ({ order: i, text: given[i] || placeholderStatement(i + 1), placeholder: !given[i] }));
        const definition = S("definition");
        const data = {
          requiredLevel: level, criticality: crit, category: S("category") || null, manuallyAdded: true, isModified: true, addedInVersion: version,
          definition: definition || PLACEHOLDER_DEFINITION, definitionMissing: !definition,
          retired: false, retiredReason: null, retiredByName: null, retiredAt: null,
        };
        const comp = existing
          ? await prisma.competency.update({ where: { id: existing.id }, data })
          : await prisma.competency.create({ data: { organisationId: org.id, name, ...data } });
        await prisma.competencyStatement.deleteMany({ where: { competencyId: comp.id } });
        await prisma.competencyStatement.createMany({ data: statements.map((s) => ({ ...s, competencyId: comp.id })) });
        await log(`${existing ? "Reinstated" : "Added"} competency "${comp.name}" (manually added)`, "Competency", comp.id, existing ? { retired: true } : undefined, { name: comp.name, requiredLevel: level, criticality: crit, placeholders: statements.filter((s) => s.placeholder).length });
        return NextResponse.json({ ok: true, id: comp.id });
      }
      case "setCompStatements": {
        const comp = await prisma.competency.findFirst({ where: { id: S("competencyId"), organisationId: org.id }, include: { statements: { orderBy: { order: "asc" } } } });
        if (!comp) return bad(t("Competency not found"));
        const given = Array.isArray(p.statements) ? (p.statements as unknown[]).map((x) => String(x ?? "").trim()) : [];
        const statements = [0, 1, 2].map((i) => ({ order: i, text: given[i] || placeholderStatement(i + 1), placeholder: !given[i] }));
        await prisma.competencyStatement.deleteMany({ where: { competencyId: comp.id } });
        await prisma.competencyStatement.createMany({ data: statements.map((s) => ({ ...s, competencyId: comp.id })) });
        await prisma.competency.update({ where: { id: comp.id }, data: { isModified: true } });
        await log(`Edited behavioural statements for ${comp.name}`, "Competency", comp.id, comp.statements.map((s) => s.placeholder ? "(placeholder)" : s.text), statements.map((s) => s.placeholder ? "(placeholder)" : s.text));
        return NextResponse.json({ ok: true });
      }
      case "setCompDefinition": {
        const comp = await orgComp(S("competencyId"));
        if (!comp) return bad(t("Competency not found"));
        const def = S("definition");
        if (!def) return bad(t("Enter the competency definition"));
        await prisma.competency.update({ where: { id: comp.id }, data: { definition: def, definitionMissing: false, isModified: true } });
        // The definition flag (if any) is satisfied by this edit.
        await prisma.flagQueueItem.updateMany({ where: { organisationId: org.id, status: "open", kind: "definition", payloadJson: { contains: comp.id } }, data: { status: "resolved", resolution: "Definition added", resolvedByName: user.name, resolvedAt: new Date() } });
        await log(`Edited the definition of ${comp.name}`, "Competency", comp.id, { definition: comp.definitionMissing ? null : comp.definition }, { definition: def });
        return NextResponse.json({ ok: true });
      }
      case "retireCompetency": {
        const reason = S("reason");
        if (!reason) return bad(t("Give a reason for retiring this competency"));
        const comp = await orgComp(S("competencyId"));
        if (!comp) return bad(t("Competency not found"));
        await prisma.competency.update({ where: { id: comp.id }, data: { retired: true, retiredReason: reason, retiredByName: user.name, retiredAt: new Date() } });
        await log(`Retired competency "${comp.name}"`, "Competency", comp.id, { retired: false }, { retired: true, reason }, reason);
        return NextResponse.json({ ok: true });
      }
      case "setCompCriticality": {
        const crit = CRIT("criticality");
        if (!crit) return bad(t("Criticality must be C1–C4"));
        const comp = await orgComp(S("competencyId"));
        if (!comp) return bad(t("Competency not found"));
        await prisma.competency.update({ where: { id: comp.id }, data: { criticality: crit, isModified: true } });
        await log(`Set ${comp.name} criticality to ${crit}`, "Competency", comp.id, { criticality: comp.criticality }, { criticality: crit });
        return NextResponse.json({ ok: true });
      }
      case "setCompLevel": {
        const level = LVL("requiredLevel");
        const comp = await orgComp(S("competencyId"));
        if (!comp) return bad(t("Competency not found"));
        await prisma.competency.update({ where: { id: comp.id }, data: { requiredLevel: level, isModified: true } });
        await log(`Set ${comp.name} required level to L${level}`, "Competency", comp.id, { requiredLevel: comp.requiredLevel }, { requiredLevel: level });
        return NextResponse.json({ ok: true });
      }
      case "addRoleComp": {
        const level = LVL("requiredLevel");
        const comp = await orgComp(S("competencyId"));
        const role = await prisma.role.findFirst({ where: { id: S("roleId"), organisationId: org.id } });
        if (!comp || !role) return bad(t("Choose a role"));
        if (await prisma.roleCompetency.findUnique({ where: { roleId_competencyId: { roleId: role.id, competencyId: comp.id } } })) return bad(t("{title} already requires {name}", { title: role.title, name: comp.name }));
        await prisma.roleCompetency.create({ data: { roleId: role.id, competencyId: comp.id, requiredLevel: level } });
        await log(`Mapped ${comp.name} to ${role.title} at L${level}`, "Competency", comp.id, undefined, { role: role.title, requiredLevel: level });
        return NextResponse.json({ ok: true });
      }
      case "deleteCompetency": {
        const comp = await orgComp(S("competencyId"));
        if (!comp) return bad(t("Competency not found"));
        await prisma.competency.update({ where: { id: comp.id }, data: { retired: true, retiredReason: S("reason") || "Deleted — removed from every role", retiredByName: user.name, retiredAt: new Date(), isModified: true } });
        const removed = await prisma.roleCompetency.deleteMany({ where: { competencyId: comp.id } });
        await log(`Deleted competency "${comp.name}" — removed from the framework and ${removed.count} role survey${removed.count === 1 ? "" : "s"}`, "Competency", comp.id, { retired: false, roles: removed.count }, { retired: true });
        return NextResponse.json({ ok: true });
      }

      // ------------------------------------------------------------------ domain taxonomy
      case "addDomain": {
        const name = S("name");
        if (!name) return bad(t("Enter a domain name"));
        if (await domainNamed(name)) return bad(t("That domain already exists"));
        const crit = CRIT("criticality") ?? "C2";
        const rank = await prisma.domain.count({ where: { organisationId: org.id } });
        const dom = await prisma.domain.create({ data: { organisationId: org.id, name, knowledgeArea: S("knowledgeArea") || name, criticality: crit, rank } });
        await log(`Added domain "${dom.name}"`, "Domain", dom.id, undefined, { name: dom.name, knowledgeArea: dom.knowledgeArea, criticality: crit });
        return NextResponse.json({ ok: true, id: dom.id });
      }
      case "renameDomain": {
        const name = S("name");
        if (!name) return bad(t("Enter a domain name"));
        const dom = await orgDomain(S("domainId"));
        if (!dom) return bad(t("Domain not found"));
        if (name === dom.name) return NextResponse.json({ ok: true });
        const clash = await domainNamed(name);
        if (clash && clash.id !== dom.id) return bad(t("A domain called {name} already exists", { name }));
        // A renamed domain keeps its default criticality; a knowledge area still equal to the old
        // name follows the rename.
        await prisma.domain.update({ where: { id: dom.id }, data: { name, knowledgeArea: !dom.knowledgeArea || dom.knowledgeArea === dom.name ? name : dom.knowledgeArea } });
        await log(`Renamed domain "${dom.name}" to "${name}"`, "Domain", dom.id, { name: dom.name }, { name });
        return NextResponse.json({ ok: true });
      }
      case "setDomainKA": {
        const dom = await orgDomain(S("domainId"));
        if (!dom) return bad(t("Domain not found"));
        const ka = S("knowledgeArea") || dom.name; // defaults to the domain name
        if (ka === (dom.knowledgeArea || dom.name)) return NextResponse.json({ ok: true });
        await prisma.domain.update({ where: { id: dom.id }, data: { knowledgeArea: ka } });
        await log(`Set knowledge area of ${dom.name} to "${ka}"`, "Domain", dom.id, { knowledgeArea: dom.knowledgeArea || dom.name }, { knowledgeArea: ka });
        return NextResponse.json({ ok: true });
      }
      case "setDomainCriticality": {
        const crit = CRIT("criticality");
        if (!crit) return bad(t("Criticality must be C1–C4"));
        const dom = await orgDomain(S("domainId"));
        if (!dom) return bad(t("Domain not found"));
        await prisma.domain.update({ where: { id: dom.id }, data: { criticality: crit } });
        await log(`Set default criticality of ${dom.name} to ${crit}`, "Domain", dom.id, { criticality: dom.criticality || "C2" }, { criticality: crit });
        return NextResponse.json({ ok: true });
      }
      case "removeDomain": {
        const dom = await orgDomain(S("domainId"));
        if (!dom) return bad(t("Domain not found"));
        const count = await prisma.skill.count({ where: { domainId: dom.id, retired: false } });
        if (count > 0) return bad(t("Move its skills out first — a domain must be empty to remove"));
        await prisma.skill.updateMany({ where: { domainId: dom.id }, data: { domainId: null } }); // retired skills keep their record
        await prisma.domain.delete({ where: { id: dom.id } });
        await log(`Removed domain "${dom.name}"`, "Domain", dom.id, { name: dom.name }, undefined);
        return NextResponse.json({ ok: true });
      }
      default:
        return bad(t("Unknown action"));
    }
  });
}

function bad(msg: string) {
  return NextResponse.json({ error: msg }, { status: 400 });
}

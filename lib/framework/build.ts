// Build the canonical framework (the reference spine) from the three applied sources — the JD
// tables (structured workbook or AI-parsed PDF / DOCX, same shape), the framework workbook
// (Skills Taxonomy + Competency Dictionary) and the employee master (headcounts). BRD v2.1 §6.2:
//  - runs once per cycle; a rebuild (mode "fresh") discards every Draft edit and recreates
//    version "v1 (draft)", unlocked, with a version note naming its sources;
//  - org-level required level = the highest any role requires; role department / level come
//    from the JD Summary; skills not in the client taxonomy are filed under "Uncategorised";
//  - initial criticality from required level (4 = C1 … 1 = C4), domains default to C2;
//  - a missing / invalid Required Level is flagged, never defaulted (decision 9);
//  - a competency without a definition gets a placeholder and is flagged; every competency
//    carries exactly three behavioural statements (blanks stored as placeholders).
import "server-only";
import { prisma } from "@/lib/db/prisma";
import { critFromRequired, DEFAULT_COMP_REQUIRED } from "@/lib/rules";
import {
  canonKey, editDistance, FLAG_OPTIONS, UNCATEGORISED, PLACEHOLDER_DEFINITION, placeholderStatement, nextMajor,
  type JdTables, type CfTables,
} from "@/lib/framework/tables";
import type { ParsedJD } from "@/lib/ai/framework-parser";

/** Role type from its job-level band. */
export const TYPE_BY_LEVEL: Record<string, string> = { L1: "Frontline", L2: "Individual contributor", L3: "Specialist", L4: "Manager", L5: "Leader", L6: "Executive" };
export function roleTypeFor(level: string | null | undefined, fallback?: string | null): string | null {
  const lv = String(level || "").trim().toUpperCase();
  return TYPE_BY_LEVEL[lv] || fallback || (lv ? "Role" : null);
}

export interface Provenance { source?: string; sourceJds?: string[]; canonicalisedFrom?: string[]; confirmedBy?: string | null; amendment?: string; retiredDomain?: string }
export function readProvenance(json: string | null | undefined): Provenance {
  try { return json ? (JSON.parse(json) as Provenance) : {}; } catch { return {}; }
}

export interface BuildInput {
  jd: JdTables;
  cf: CfTables | null;
  /** fresh = rebuild from scratch (discards Draft edits); merge = add what is new, change nothing. */
  mode: "fresh" | "merge";
  /** structured = the client's own workbook; ai = AI-parsed JDs (skills count as "proposed by AI"). */
  source: "structured" | "ai";
  /** Version note, naming the sources. */
  sourceNote: string;
  /** Extra flags raised by the AI parser. */
  aiFlags?: ParsedJD["flags"];
}

export interface BuildStats {
  domains: number; skills: number; roles: number; roleSkills: number;
  competencies: number; roleCompetencies: number; flags: number; uncategorised: number;
}

/** The current framework version, or null. */
export async function currentVersion(organisationId: string) {
  return prisma.frameworkVersion.findFirst({ where: { organisationId, current: true } });
}

/** Ensure there is a current draft framework version; return it. A locked current version is
 *  superseded by a new major draft (v3 → v4) — the "Unlock & new version" rule. */
export async function ensureDraftVersion(organisationId: string) {
  const current = await currentVersion(organisationId);
  if (current && current.status === "draft") return current;
  if (current) await prisma.frameworkVersion.update({ where: { id: current.id }, data: { current: false } });
  return prisma.frameworkVersion.create({
    data: { organisationId, version: current ? nextMajor(current.version) : "v1", status: "draft", current: true },
  });
}

type FlagSeed = { item: string; issue: string; kind: string; source: string; suggestedAction: string; payload: Record<string, unknown> };
const jdsLabel = (n: number, one?: string) => (n === 1 && one ? `${one} JD` : `${n} JD${n === 1 ? "" : "s"}`);

export async function buildFramework(organisationId: string, input: BuildInput): Promise<BuildStats> {
  const { jd, cf, mode } = input;
  const stats: BuildStats = { domains: 0, skills: 0, roles: 0, roleSkills: 0, competencies: 0, roleCompetencies: 0, flags: 0, uncategorised: 0 };
  const flags: FlagSeed[] = [];

  // ---- Rebuild: discard the Draft framework entirely (confirmed by the caller).
  if (mode === "fresh") {
    await prisma.flagQueueItem.deleteMany({ where: { organisationId } });
    await prisma.role.deleteMany({ where: { organisationId } });
    await prisma.skill.deleteMany({ where: { organisationId } });
    await prisma.competency.deleteMany({ where: { organisationId } });
    await prisma.domain.deleteMany({ where: { organisationId } });
    await prisma.frameworkVersion.deleteMany({ where: { organisationId } });
    await prisma.organisation.update({ where: { id: organisationId }, data: { frameworkVersion: "draft" } });
  }
  const version = mode === "fresh"
    ? await prisma.frameworkVersion.create({ data: { organisationId, version: "v1", status: "draft", current: true, note: input.sourceNote } })
    : await ensureDraftVersion(organisationId);

  // ---- Domains: the client taxonomy seeds the admin-owned domains (knowledge area defaults to
  // the domain name, default criticality C2). Skills outside it go to "Uncategorised".
  const existingDomains = await prisma.domain.findMany({ where: { organisationId } });
  const domainByKey = new Map(existingDomains.map((d) => [d.name.trim().toLowerCase(), d]));
  const taxonomyDomains = [...new Set((cf?.taxonomy || []).map((t) => t.domain.trim()).filter(Boolean))];
  let rank = existingDomains.length;
  for (const name of taxonomyDomains) {
    if (domainByKey.has(name.toLowerCase())) continue;
    const d = await prisma.domain.create({ data: { organisationId, name, knowledgeArea: name, criticality: "C2", rank: rank++ } });
    domainByKey.set(name.toLowerCase(), d);
  }
  const ensureDomain = async (name: string) => {
    let d = domainByKey.get(name.toLowerCase());
    if (!d) { d = await prisma.domain.create({ data: { organisationId, name, knowledgeArea: name, criticality: "C2", rank: name === UNCATEGORISED ? 999 : rank++ } }); domainByKey.set(name.toLowerCase(), d); }
    return d;
  };

  // Taxonomy lookup by canonical skill key (spelling variants collapse).
  const taxBySkill = new Map<string, { domain: string; name: string; criticality?: string }>();
  (cf?.taxonomy || []).forEach((t) => { if (t.skill) taxBySkill.set(canonKey(t.skill), { domain: t.domain.trim(), name: t.skill.trim(), criticality: t.criticality }); });

  // ---- Roles (JD Summary gives department and level; Role ID kept as roleCode).
  type RoleAgg = { key: string; roleId: string; title: string; department: string; level: string };
  const roleAgg = new Map<string, RoleAgg>();
  const roleKey = (roleId: string, title: string) => (roleId || title).trim().toLowerCase();
  jd.summary.forEach((r) => roleAgg.set(roleKey(r.roleId, r.title), { key: roleKey(r.roleId, r.title), roleId: r.roleId, title: r.title.trim(), department: r.department, level: r.level }));
  [...jd.roleSkills, ...jd.roleComps].forEach((r) => {
    const k = roleKey(r.roleId, r.title);
    if (!roleAgg.has(k)) roleAgg.set(k, { key: k, roleId: r.roleId, title: r.title.trim(), department: "", level: "" });
  });
  // Role titles are unique per organisation; two Role IDs sharing a title are disambiguated.
  const titleCount = new Map<string, number>();
  [...roleAgg.values()].forEach((r) => titleCount.set(r.title.toLowerCase(), (titleCount.get(r.title.toLowerCase()) || 0) + 1));
  const roleIdByKey = new Map<string, string>();
  const roleTitleByKey = new Map<string, string>();
  for (const r of roleAgg.values()) {
    const title = (titleCount.get(r.title.toLowerCase()) || 0) > 1 && r.roleId && r.roleId !== r.title ? `${r.title} (${r.roleId})` : r.title;
    const roleCode = r.roleId && r.roleId !== r.title ? r.roleId : null;
    const existing = await prisma.role.findUnique({ where: { organisationId_title: { organisationId, title } } });
    const role = existing ?? await prisma.role.create({
      data: { organisationId, title, roleCode, department: r.department || null, jobLevel: r.level || null, type: roleTypeFor(r.level) },
    });
    roleIdByKey.set(r.key, role.id);
    roleTitleByKey.set(r.key, title);
    stats.roles++;
  }

  // ---- Skills: canonicalise, aggregate levels across roles (org level = highest).
  type SkillAgg = { name: string; variants: Set<string>; levels: number[]; roles: Map<string, { levels: number[]; invalid: string[] }> };
  const skillAgg = new Map<string, SkillAgg>();
  jd.roleSkills.forEach((r) => {
    const key = canonKey(r.skill);
    if (!key) return;
    let a = skillAgg.get(key);
    if (!a) { a = { name: taxBySkill.get(key)?.name || r.skill.trim(), variants: new Set(), levels: [], roles: new Map() }; skillAgg.set(key, a); }
    a.variants.add(r.skill.trim());
    const rk = roleKey(r.roleId, r.title);
    const ra = a.roles.get(rk) || { levels: [], invalid: [] };
    if (r.requiredLevel != null) { ra.levels.push(r.requiredLevel); a.levels.push(r.requiredLevel); } else ra.invalid.push(r.raw ?? "");
    a.roles.set(rk, ra);
  });

  const existingSkills = new Map((await prisma.skill.findMany({ where: { organisationId } })).map((s) => [canonKey(s.name), s]));
  const skillIdByKey = new Map<string, string>();
  for (const [key, a] of skillAgg) {
    const tax = taxBySkill.get(key);
    const typical = a.levels.length ? Math.max(...a.levels) : null;
    const sourceJds = [...a.roles.keys()].map((k) => roleTitleByKey.get(k) || k).sort();
    const prior = existingSkills.get(key);
    if (prior) { skillIdByKey.set(key, prior.id); continue; } // merge never overwrites
    const dom = await ensureDomain(tax?.domain || UNCATEGORISED);
    if (!tax?.domain) stats.uncategorised++;
    const skill = await prisma.skill.create({
      data: {
        organisationId, name: a.name, domainId: dom.id,
        typicalRequired: typical,
        criticality: tax?.criticality || critFromRequired(typical), // null → inherit the domain default
        sourceRoles: a.roles.size,
        proposedByAi: input.source === "ai",
        confirmed: input.source !== "ai",
        addedInVersion: version.version,
        provenanceJson: JSON.stringify({
          source: input.source === "ai" ? "AI JD parsing" : "Structured JD workbook",
          sourceJds,
          canonicalisedFrom: [...a.variants].filter((v) => v !== a.name),
          confirmedBy: null,
        } satisfies Provenance),
      },
    });
    skillIdByKey.set(key, skill.id);
    stats.skills++;
  }

  // Role → skill mappings; a pair without any valid level is flagged instead of defaulted.
  const rsRows: { roleId: string; skillId: string; requiredLevel: number }[] = [];
  for (const [key, a] of skillAgg) {
    const skillId = skillIdByKey.get(key)!;
    for (const [rk, ra] of a.roles) {
      const roleId = roleIdByKey.get(rk);
      if (!roleId) continue;
      if (ra.levels.length) rsRows.push({ roleId, skillId, requiredLevel: Math.max(...ra.levels) });
      else {
        const title = roleTitleByKey.get(rk) || rk;
        flags.push({
          item: a.name, kind: "level", source: jdsLabel(1, title),
          issue: `Required level ${ra.invalid[0] ? `"${ra.invalid[0]}" is not 1–4` : "is missing"} for ${title}`,
          suggestedAction: "Set the required level (L1–L4)",
          payload: { itemType: "skill", skillId, roleId, role: title },
        });
      }
    }
  }
  if (rsRows.length) stats.roleSkills = (await prisma.roleSkill.createMany({ data: rsRows, skipDuplicates: true })).count;

  // ---- Competencies: the dictionary plus any the JDs name (dictionary spelling wins).
  type CompAgg = { name: string; definition: string; category: string; statements: string[]; criticality?: string; levels: number[]; roles: Map<string, { levels: number[]; invalid: string[] }> };
  const compAgg = new Map<string, CompAgg>();
  (cf?.dictionary || []).forEach((d) => {
    const key = canonKey(d.competency);
    if (key && !compAgg.has(key)) compAgg.set(key, { name: d.competency.trim(), definition: d.definition.trim(), category: d.category, statements: d.statements, criticality: d.criticality, levels: [], roles: new Map() });
  });
  jd.roleComps.forEach((r) => {
    const key = canonKey(r.competency);
    if (!key) return;
    let a = compAgg.get(key);
    if (!a) { a = { name: r.competency.trim(), definition: "", category: "", statements: [], levels: [], roles: new Map() }; compAgg.set(key, a); }
    const rk = roleKey(r.roleId, r.title);
    const ra = a.roles.get(rk) || { levels: [], invalid: [] };
    if (r.requiredLevel != null) { ra.levels.push(r.requiredLevel); a.levels.push(r.requiredLevel); } else ra.invalid.push(r.raw ?? "");
    a.roles.set(rk, ra);
  });
  const existingComps = new Map((await prisma.competency.findMany({ where: { organisationId } })).map((c) => [canonKey(c.name), c]));
  const compIdByKey = new Map<string, string>();
  for (const [key, a] of compAgg) {
    const prior = existingComps.get(key);
    if (prior) { compIdByKey.set(key, prior.id); continue; }
    const required = a.levels.length ? Math.max(...a.levels) : DEFAULT_COMP_REQUIRED;
    const missing = !a.definition;
    const statements = [0, 1, 2].map((i) => (a.statements[i] || "").trim());
    const comp = await prisma.competency.create({
      data: {
        organisationId, name: a.name,
        definition: missing ? PLACEHOLDER_DEFINITION : a.definition,
        definitionMissing: missing,
        category: a.category || null,
        requiredLevel: required,
        criticality: a.criticality || critFromRequired(required) || "C2",
        addedInVersion: version.version,
        statements: { create: statements.map((t, i) => ({ order: i, text: t || placeholderStatement(i + 1), placeholder: !t })) },
      },
    });
    compIdByKey.set(key, comp.id);
    stats.competencies++;
    if (missing) {
      flags.push({
        item: a.name, kind: "definition", source: a.roles.size ? jdsLabel(a.roles.size) : "Competency Dictionary",
        issue: "Missing definition — a placeholder was stored",
        suggestedAction: "Add the competency definition",
        payload: { itemType: "competency", competencyId: comp.id },
      });
    }
  }
  const rcRows: { roleId: string; competencyId: string; requiredLevel: number }[] = [];
  for (const [key, a] of compAgg) {
    const competencyId = compIdByKey.get(key)!;
    for (const [rk, ra] of a.roles) {
      const roleId = roleIdByKey.get(rk);
      if (!roleId) continue;
      if (ra.levels.length) rcRows.push({ roleId, competencyId, requiredLevel: Math.max(...ra.levels) });
      else {
        const title = roleTitleByKey.get(rk) || rk;
        flags.push({
          item: a.name, kind: "level", source: jdsLabel(1, title),
          issue: `Required level ${ra.invalid[0] ? `"${ra.invalid[0]}" is not 1–4` : "is missing"} for ${title}`,
          suggestedAction: "Set the required level (L1–L4)",
          payload: { itemType: "competency", competencyId, roleId, role: title },
        });
      }
    }
  }
  if (rcRows.length) stats.roleCompetencies = (await prisma.roleCompetency.createMany({ data: rcRows, skipDuplicates: true })).count;

  // ---- Skill-vs-competency overlap: the same name arrives as both.
  for (const [key, a] of skillAgg) {
    if (!compIdByKey.has(key)) continue;
    flags.push({
      item: a.name, kind: "vs", source: jdsLabel(a.roles.size),
      issue: "Appears both as a skill and as a competency",
      suggestedAction: "Keep as skill",
      payload: { skillId: skillIdByKey.get(key), competencyId: compIdByKey.get(key) },
    });
  }

  // ---- Probable aliases: near-identical canonical names that did not collapse exactly.
  const keys = [...skillAgg.keys()].filter((k) => k.length >= 8);
  for (let i = 0; i < keys.length; i++) {
    for (let j = i + 1; j < keys.length; j++) {
      const d = editDistance(keys[i], keys[j]);
      if (d > 2) continue;
      const A = skillAgg.get(keys[i])!, B = skillAgg.get(keys[j])!;
      // The less-used spelling is the alias of the more-used one.
      const [alias, target, ak, tk] = A.roles.size >= B.roles.size ? [B, A, keys[j], keys[i]] : [A, B, keys[i], keys[j]];
      flags.push({
        item: alias.name, kind: "alias", source: jdsLabel(alias.roles.size),
        issue: `Probable alias of "${target.name}"`,
        suggestedAction: `Merge into "${target.name}"`,
        payload: { skillId: skillIdByKey.get(ak), targetSkillId: skillIdByKey.get(tk), target: target.name },
      });
    }
  }

  // ---- Flags the AI parser raised (new skill / alias / level / overlap).
  const skillIdByName = (item: string) => {
    const quoted = item.match(/['"‘“]([^'"’”]+)['"’”]/)?.[1] || item;
    return skillIdByKey.get(canonKey(quoted)) || null;
  };
  for (const f of input.aiFlags || []) {
    if (!FLAG_OPTIONS[f.kind]) continue;
    const skillId = skillIdByName(f.item);
    flags.push({
      item: f.item, kind: f.kind, issue: f.issue, source: "AI JD parsing",
      suggestedAction: f.options?.[0] || FLAG_OPTIONS[f.kind][0],
      payload: { skillId, aiOptions: f.options || [] },
    });
  }

  if (flags.length) {
    await prisma.flagQueueItem.createMany({
      data: flags.map((f) => ({
        organisationId, item: f.item, issue: f.issue, kind: f.kind, source: f.source, suggestedAction: f.suggestedAction,
        optionsJson: JSON.stringify(FLAG_OPTIONS[f.kind]), payloadJson: JSON.stringify(f.payload),
      })),
    });
  }
  stats.flags = flags.length;
  stats.domains = await prisma.domain.count({ where: { organisationId } });

  if (mode === "merge") {
    await prisma.frameworkVersion.update({ where: { id: version.id }, data: { note: [version.note, input.sourceNote].filter(Boolean).join(" · ") } });
  }
  return stats;
}

/**
 * Fold one skill into another (flag resolutions "Map to existing" / "Merge into existing"): the
 * source's role mappings move to the target (highest level wins on a clash), its provenance is
 * recorded as a canonicalised spelling of the target, and the source is removed. Draft only.
 */
export async function mergeSkillInto(sourceId: string, targetId: string) {
  if (sourceId === targetId) return;
  const [src, tgt] = await Promise.all([
    prisma.skill.findUnique({ where: { id: sourceId }, include: { roleSkills: true } }),
    prisma.skill.findUnique({ where: { id: targetId }, include: { roleSkills: true } }),
  ]);
  if (!src || !tgt) throw new Error("Skill not found");
  const tgtByRole = new Map(tgt.roleSkills.map((rs) => [rs.roleId, rs]));
  for (const rs of src.roleSkills) {
    const t = tgtByRole.get(rs.roleId);
    if (!t) await prisma.roleSkill.create({ data: { roleId: rs.roleId, skillId: tgt.id, requiredLevel: rs.requiredLevel } });
    else if (rs.requiredLevel > t.requiredLevel) await prisma.roleSkill.update({ where: { id: t.id }, data: { requiredLevel: rs.requiredLevel } });
  }
  const sp = readProvenance(src.provenanceJson), tp = readProvenance(tgt.provenanceJson);
  const levels = (await prisma.roleSkill.findMany({ where: { skillId: tgt.id }, select: { requiredLevel: true } })).map((x) => x.requiredLevel);
  await prisma.skill.update({
    where: { id: tgt.id },
    data: {
      typicalRequired: levels.length ? Math.max(...levels) : tgt.typicalRequired,
      sourceRoles: levels.length,
      provenanceJson: JSON.stringify({
        ...tp,
        sourceJds: [...new Set([...(tp.sourceJds || []), ...(sp.sourceJds || [])])].sort(),
        canonicalisedFrom: [...new Set([...(tp.canonicalisedFrom || []), src.name, ...(sp.canonicalisedFrom || [])])],
      }),
    },
  });
  await prisma.skill.delete({ where: { id: src.id } });
}

/** Recompute a skill's typical (highest) required level and role count from its mappings. */
export async function refreshSkillAggregate(skillId: string) {
  const levels = (await prisma.roleSkill.findMany({ where: { skillId }, select: { requiredLevel: true } })).map((x) => x.requiredLevel);
  return prisma.skill.update({ where: { id: skillId }, data: { typicalRequired: levels.length ? Math.max(...levels) : null, sourceRoles: levels.length } });
}

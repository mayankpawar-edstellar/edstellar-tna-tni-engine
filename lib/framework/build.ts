// Build/merge the canonical framework (the reference spine) from parsed JD + competency data —
// either AI-parsed free text or the structured JD / competency-framework workbooks (rules-based,
// no AI). Writes into the current DRAFT framework version. Respects isModified (never overwrites a
// human edit). BRD §6.2/§6.3. The competency framework file is optional (prototype v2.0): without
// it, competencies come from the job descriptions and domains/criticality are derived.
import "server-only";
import { prisma } from "@/lib/db/prisma";
import type { ParsedJD, ParsedCompetency, ParsedRole } from "@/lib/ai/framework-parser";
import { sheetObjects, col, type Sheet } from "@/lib/framework/workbook";

// --------------------------------------------------------------------------- derivation rules
// Used only where the uploaded files don't say (prototype v2.0 buildFrameworkFromImports).

/** Domain grouping fallback when no taxonomy file was uploaded. */
export function deriveDomain(skill: string): string {
  const s = (skill || "").toLowerCase();
  if (/safety|hazard|permit|emergency|\brisk\b|hse|incident|toxic/.test(s)) return "Health, Safety & Environment";
  if (/quality|gmp|audit|validation|complian|regulat/.test(s)) return "Quality & Compliance";
  if (/maintenance|reliab|rotating|equipment|instrument|mechanical|electrical/.test(s)) return "Maintenance & Reliability";
  if (/data|analytic|iot|digital|visualis|cyber|automation|software/.test(s)) return "Digital & Data";
  if (/process|operation|control|manufactur|production/.test(s)) return "Process & Operations";
  if (/leadership|coaching|performance|change|management|negotiat|planning|s&op|commercial|strateg/.test(s)) return "Leadership & Management";
  return "General capabilities";
}

/** Skill criticality when the framework file has no Criticality column. */
export function deriveSkillCrit(skill: string, domain?: string | null): string {
  const s = (skill + " " + (domain || "")).toLowerCase();
  if (/safety|hazard|permit|emergency|\brisk\b|complian|regulat|hse|incident|toxic/.test(s)) return "C1";
  if (/quality|validation|gmp|audit|reliab|maintenance|process|engineering|operation|manufactur|cyber|privacy|instrument|control/.test(s)) return "C2";
  if (/document|report|admin|housekeep|filing|scheduling|logistic|onboarding|clerical/.test(s)) return "C4";
  return "C3";
}

/** Competency criticality when the framework file doesn't give one (not derived from level). */
export function deriveCompCrit(c: string): string {
  const s = (c || "").toLowerCase();
  if (/leadership|decision|change|strategic|accountab/.test(s)) return "C1";
  if (/communication|collaboration|problem|customer/.test(s)) return "C2";
  return "C3";
}

/** Role type from its job-level band. */
export const TYPE_BY_LEVEL: Record<string, string> = { L1: "Frontline", L2: "Individual contributor", L3: "Specialist", L4: "Manager", L5: "Leader", L6: "Executive" };
export function roleTypeFor(level: string | null | undefined, fallback?: string | null): string | null {
  const lv = String(level || "").trim().toUpperCase();
  return TYPE_BY_LEVEL[lv] || fallback || (lv ? "Role" : null);
}

const isCrit = (c: unknown): c is string => typeof c === "string" && /^C[1-4]$/.test(c.trim().toUpperCase());
const lvl = (v: unknown) => Math.max(1, Math.min(4, Math.round(Number(v) || 1)));

export interface BuildOptions {
  /** Whether the competency-framework file was provided (only affects the version note). */
  hasCF?: boolean;
  /** Free-text provenance for the version note, e.g. "12 uploaded job descriptions". */
  sourceNote?: string;
}

/**
 * Rules-based parse of the structured workbooks (no AI): the JD workbook's long-format
 * role → skill / role → competency sheets (+ the JD summary for department and level), and —
 * when provided — the competency framework's skills taxonomy and competency dictionary.
 * Returns null when the JD workbook has no recognisable role→skill sheet.
 */
export function parseStructuredWorkbooks(jdSheets: Sheet[], cfSheets: Sheet[] | null): { jd: ParsedJD; comps: ParsedCompetency[] } | null {
  const find = (sheets: Sheet[], re: RegExp, keys: string[]) => {
    const named = sheets.find((s) => re.test(s.name));
    if (named && sheetObjects(named, keys).length) return sheetObjects(named, keys);
    for (const s of sheets) { const rows = sheetObjects(s, keys); if (rows.length) return rows; }
    return [];
  };
  const skillRows = find(jdSheets, /role.?skill/i, ["Skill", "Required Level"]).filter((r) => col(r, "Job Title", "Role") && col(r, "Skill"));
  if (!skillRows.length) return null;
  const summary = find(jdSheets, /summary|^jd|description/i, ["Job Title", "Level"]);
  const compRows = find(jdSheets, /role.?comp/i, ["Competency", "Required Level"]).filter((r) => col(r, "Job Title", "Role") && col(r, "Competency"));

  const taxonomy = cfSheets ? find(cfSheets, /taxonomy/i, ["Domain", "Skill"]) : [];
  const dictionary = cfSheets ? find(cfSheets, /dictionary/i, ["Competency"]) : [];

  const skillDom = new Map<string, string>(), skillCrit = new Map<string, string>(), domDef = new Map<string, string>();
  taxonomy.forEach((d) => {
    const sk = col(d, "Skill"), dom = col(d, "Domain");
    if (!sk) return;
    if (dom) { skillDom.set(sk, dom); domDef.set(dom, col(d, "Domain Definition", "Definition")); }
    const c = col(d, "Criticality").toUpperCase();
    skillCrit.set(sk, isCrit(c) ? c : deriveSkillCrit(sk, dom));
  });

  const roles = new Map<string, ParsedRole>();
  const roleOf = (title: string, dept?: string) => {
    let r = roles.get(title);
    if (!r) { r = { title, department: dept || null, jobLevel: null, type: null, skills: [], competencies: [] }; roles.set(title, r); }
    if (!r.department && dept) r.department = dept;
    return r;
  };
  summary.forEach((r) => {
    const title = col(r, "Job Title", "Role");
    if (!title) return;
    const role = roleOf(title, col(r, "Department"));
    role.jobLevel = col(r, "Level", "Job Level") || null;
    role.type = roleTypeFor(role.jobLevel);
  });
  skillRows.forEach((r) => {
    const sk = col(r, "Skill");
    roleOf(col(r, "Job Title", "Role"), col(r, "Department")).skills.push({ name: sk, requiredLevel: lvl(col(r, "Required Level")), domain: skillDom.get(sk) || null, criticality: skillCrit.get(sk) || null });
  });
  compRows.forEach((r) => {
    roleOf(col(r, "Job Title", "Role"), col(r, "Department")).competencies.push({ name: col(r, "Competency"), requiredLevel: lvl(col(r, "Required Level")) });
  });

  const domains = [...new Set(skillDom.values())].map((name) => ({ name, knowledgeArea: domDef.get(name) || null, criticality: null }));
  const jd: ParsedJD = { roles: [...roles.values()], domains, flags: [] };

  // Competencies: the dictionary when provided, otherwise the JDs' competency names.
  const compMax = new Map<string, number>();
  compRows.forEach((r) => { const c = col(r, "Competency"); compMax.set(c, Math.max(compMax.get(c) || 0, lvl(col(r, "Required Level")))); });
  const dict = new Map(dictionary.filter((c) => col(c, "Competency")).map((c) => [col(c, "Competency"), c]));
  const names = new Set([...compMax.keys(), ...dict.keys()]);
  const comps: ParsedCompetency[] = [...names].map((name) => {
    const d = dict.get(name);
    const def = d ? col(d, "Definition") : "";
    const cc = d ? col(d, "Criticality").toUpperCase() : "";
    return {
      name, definition: def || null, category: d ? col(d, "Category") || null : null,
      requiredLevel: compMax.get(name) || lvl(d ? col(d, "Required Level") : 3),
      criticality: isCrit(cc) ? cc : null,
      statements: def ? [def] : [],
    };
  });
  return { jd, comps };
}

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

/**
 * Bump the current draft version's minor number (v1 → v1.1 → v1.2) — every governance edit to
 * the spine versions the framework (prototype v2.0 bumpFwVer). Returns the new version label.
 */
export async function bumpDraftVersion(organisationId: string): Promise<string> {
  const v = await ensureDraftVersion(organisationId);
  const m = v.version.match(/^v(\d+)(?:\.(\d+))?/);
  const next = m ? `v${m[1]}.${(m[2] ? Number(m[2]) : 0) + 1}` : `${v.version}.1`;
  // Organisation.frameworkVersion stays "draft" until lock (the lock route stamps the label).
  await prisma.frameworkVersion.update({ where: { id: v.id }, data: { version: next } });
  return next;
}

export async function buildFrameworkFromParse(
  organisationId: string,
  jd: ParsedJD | null,
  comps: ParsedCompetency[] | null,
  opts: BuildOptions = {}
): Promise<BuildStats> {
  const version = await ensureDraftVersion(organisationId);
  const stats: BuildStats = { domains: 0, skills: 0, roles: 0, roleSkills: 0, competencies: 0, roleCompetencies: 0, flags: 0 };

  if (jd) {
    // Domains
    for (const d of jd.domains) {
      await prisma.domain.upsert({
        where: { organisationId_name: { organisationId, name: d.name } },
        update: { knowledgeArea: d.knowledgeArea ?? undefined, criticality: d.criticality ?? undefined },
        create: { organisationId, name: d.name, knowledgeArea: d.knowledgeArea, criticality: d.criticality },
      });
    }
    const domainByName = new Map(
      (await prisma.domain.findMany({ where: { organisationId } })).map((d) => [d.name, d])
    );

    // Skills (canonical) — compute typicalRequired + sourceRoles across roles. Domain from the
    // taxonomy, else derived (never "Uncategorised"); criticality from the file, else derived.
    const skillAgg = new Map<string, { domain: string | null; crit: string | null; levels: number[] }>();
    jd.roles.forEach((r) =>
      r.skills.forEach((s) => {
        const cur = skillAgg.get(s.name) || { domain: s.domain, crit: null, levels: [] };
        cur.levels.push(s.requiredLevel);
        if (!cur.domain && s.domain) cur.domain = s.domain;
        if (!cur.crit && isCrit(s.criticality)) cur.crit = s.criticality!.toUpperCase();
        skillAgg.set(s.name, cur);
      })
    );
    for (const [name, agg] of skillAgg) {
      const domName = agg.domain || deriveDomain(name);
      let dom = domainByName.get(domName);
      if (!dom) {
        dom = await prisma.domain.upsert({ where: { organisationId_name: { organisationId, name: domName } }, update: {}, create: { organisationId, name: domName } });
        domainByName.set(domName, dom);
      }
      const typical = Math.max(...agg.levels);
      const crit = agg.crit || deriveSkillCrit(name, domName);
      const existing = await prisma.skill.findUnique({ where: { organisationId_name: { organisationId, name } } });
      if (existing?.isModified) { stats.skills++; continue; } // protect human edits
      await prisma.skill.upsert({
        where: { organisationId_name: { organisationId, name } },
        update: { domainId: dom.id, typicalRequired: typical, sourceRoles: agg.levels.length, criticality: crit, retired: false },
        create: { organisationId, name, domainId: dom.id, typicalRequired: typical, sourceRoles: agg.levels.length, criticality: crit },
      });
      stats.skills++;
    }
    // Domain default criticality = the majority criticality of its skills.
    for (const d of domainByName.values()) {
      const crits = (await prisma.skill.findMany({ where: { organisationId, domainId: d.id, retired: false }, select: { criticality: true } })).map((x) => x.criticality);
      if (!crits.length) continue;
      const cnt = new Map<string, number>();
      crits.forEach((c) => cnt.set(c, (cnt.get(c) || 0) + 1));
      const top = [...cnt.entries()].sort((a, b) => b[1] - a[1])[0][0];
      await prisma.domain.update({ where: { id: d.id }, data: { criticality: top } });
    }
    stats.domains = domainByName.size;
    const skillByName = new Map((await prisma.skill.findMany({ where: { organisationId } })).map((s) => [s.name, s]));

    // Roles + RoleSkills + (role) competencies
    for (const r of jd.roles) {
      const type = roleTypeFor(r.jobLevel, r.type);
      const role = await prisma.role.upsert({
        where: { organisationId_title: { organisationId, title: r.title } },
        update: { department: r.department ?? undefined, jobLevel: r.jobLevel ?? undefined, type: type ?? undefined },
        create: { organisationId, title: r.title, department: r.department, jobLevel: r.jobLevel, type },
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

  // Competencies: from the framework file when provided; otherwise the competency names the JDs
  // reference (the framework file is optional). Org-wide required level = max across roles.
  if ((!comps || !comps.length) && jd) {
    const max = new Map<string, number>();
    jd.roles.forEach((r) => r.competencies.forEach((c) => max.set(c.name, Math.max(max.get(c.name) || 0, c.requiredLevel))));
    comps = [...max].map(([name, requiredLevel]) => ({ name, definition: null, category: null, requiredLevel, statements: [] }));
  }
  if (comps && comps.length) {
    for (const c of comps) {
      const existing = await prisma.competency.findUnique({ where: { organisationId_name: { organisationId, name: c.name } } });
      const crit = isCrit(c.criticality) ? c.criticality!.toUpperCase() : deriveCompCrit(c.name);
      const comp = existing?.isModified
        ? existing
        : await prisma.competency.upsert({
            where: { organisationId_name: { organisationId, name: c.name } },
            update: { definition: c.definition ?? undefined, category: c.category ?? undefined, requiredLevel: c.requiredLevel, criticality: crit, retired: false },
            create: { organisationId, name: c.name, definition: c.definition, category: c.category, requiredLevel: c.requiredLevel, criticality: crit },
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

  const roleCount = jd?.roles.length ?? 0;
  await prisma.frameworkVersion.update({
    where: { id: version.id },
    data: { note: `Built from ${opts.sourceNote || `${roleCount} job description${roleCount === 1 ? "" : "s"}`}${opts.hasCF ? " and the uploaded competency framework" : " (competencies taken from the job descriptions — no framework file provided)"}` },
  });

  return stats;
}

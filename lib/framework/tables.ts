// Structured JD / framework workbook layouts (BRD v2.1 §6.2) — pure and client-safe so the
// intake screens can show and edit the same tables the server parsed.
//  - JD workbook: three sheets found by name — JD Summary (Role ID, Job Title, Department, Level),
//    Role-Skill (Role ID, Job Title, Skill, Required Level 1–4) and Role-Competency (Role ID, Job
//    Title, Competency, Required Level 1–4). Each sheet's header row is located by its "Role ID"
//    column. The PDF / DOCX path produces the same three tables through AI parsing.
//  - Framework workbook: Skills Taxonomy (Domain, Skill, Domain Definition) and Competency
//    Dictionary (Competency, Definition, plus category and descriptors where supplied).
// A missing or invalid Required Level is kept as null (flagged at build, never defaulted —
// decision 9).
import { tx } from "@/lib/i18n/config";

export interface Sheet { name: string; rows: string[][] }

export interface JdSummaryRow { roleId: string; title: string; department: string; level: string }
export interface JdSkillRow { roleId: string; title: string; skill: string; requiredLevel: number | null; raw?: string }
export interface JdCompRow { roleId: string; title: string; competency: string; requiredLevel: number | null; raw?: string }
export interface JdTables { summary: JdSummaryRow[]; roleSkills: JdSkillRow[]; roleComps: JdCompRow[] }

export interface CfTaxonomyRow { domain: string; skill: string; domainDefinition: string; criticality?: string }
export interface CfDictionaryRow { competency: string; definition: string; category: string; statements: string[]; criticality?: string; status: "valid" | "missing definition" }
export interface CfTables { taxonomy: CfTaxonomyRow[]; dictionary: CfDictionaryRow[] }

export interface JdStats { jdsParsed: number; skillRequirements: number; distinctSkills: number; competencyRequirements: number; distinctCompetencies: number; levelIssues: number }
export interface CfStats { domains: number; skills: number; competencies: number; missingDefinitions: number }

const norm = (s: string) => (s || "").toLowerCase().replace(/[^a-z0-9]/g, "");
/** Canonical key used to collapse spelling variants of one skill / competency name. */
export const canonKey = (s: string) => (s || "").toLowerCase().replace(/&/g, " and ").replace(/[^a-z0-9]/g, "");

const LEVEL_WORDS: Record<string, number> = { awareness: 1, working: 2, practitioner: 3, expert: 4 };
/** Required Level 1–4 (accepts "3", "3.0", "L3", "Practitioner"); anything else → null. */
export function parseLevel(raw: unknown): number | null {
  const s = String(raw ?? "").trim();
  if (!s) return null;
  const m = s.match(/^l?\s*([1-4])(?:\.0+)?$/i);
  if (m) return Number(m[1]);
  return LEVEL_WORDS[s.toLowerCase()] ?? null;
}

/** Header row index: the first row holding every wanted column (normalised). */
function headerIndex(sheet: Sheet, want: string[]): number {
  const w = want.map(norm);
  return sheet.rows.findIndex((r) => w.every((k) => r.some((c) => norm(c) === k)));
}
function objects(sheet: Sheet, hi: number): Record<string, string>[] {
  const hdr = sheet.rows[hi];
  return sheet.rows.slice(hi + 1)
    .filter((r) => r.some((c) => (c ?? "").trim()))
    .map((r) => Object.fromEntries(hdr.map((h, i) => [String(h || "").trim(), String(r[i] ?? "").trim()])));
}
function col(row: Record<string, string>, ...names: string[]): string {
  const want = names.map(norm);
  const k = Object.keys(row).find((h) => want.includes(norm(h)));
  return k ? row[k] : "";
}
/** Find a sheet by name (first matching pattern) whose header row holds `keys`; else any sheet that does. */
function findSheet(sheets: Sheet[], patterns: RegExp[], keys: string[]): Record<string, string>[] | null {
  for (const re of patterns) {
    for (const s of sheets.filter((x) => re.test(x.name))) {
      const hi = headerIndex(s, keys);
      if (hi >= 0) return objects(s, hi);
    }
  }
  for (const s of sheets) {
    const hi = headerIndex(s, keys);
    if (hi >= 0) return objects(s, hi);
  }
  return null;
}

/**
 * Parse the structured JD workbook. Header rows are located by "Role ID"; a workbook without a
 * Role ID column falls back to Job Title as the role key. Returns null when there is no
 * recognisable Role-Skill sheet.
 */
export function parseJdWorkbook(sheets: Sheet[]): JdTables | null {
  const byId = (keys: string[]) => ["Role ID", ...keys];
  const skillRows = findSheet(sheets, [/role.?skill/i], byId(["Skill"])) ?? findSheet(sheets, [/role.?skill/i], ["Job Title", "Skill"]);
  if (!skillRows) return null;
  const compRows = findSheet(sheets, [/role.?comp/i], byId(["Competency"])) ?? findSheet(sheets, [/role.?comp/i], ["Job Title", "Competency"]) ?? [];
  const sumRows = findSheet(sheets, [/jd.?summary/i, /summary/i], byId(["Job Title"])) ?? findSheet(sheets, [/jd.?summary/i, /summary/i], ["Job Title", "Level"]) ?? [];

  const rid = (r: Record<string, string>) => col(r, "Role ID", "RoleID") || col(r, "Job Title", "Role");
  const title = (r: Record<string, string>) => col(r, "Job Title", "Role", "Role Title") || col(r, "Role ID");
  return {
    summary: sumRows.filter((r) => title(r)).map((r) => ({ roleId: rid(r), title: title(r), department: col(r, "Department", "Function"), level: col(r, "Level", "Job Level", "Grade") })),
    roleSkills: skillRows.filter((r) => title(r) && col(r, "Skill")).map((r) => {
      const raw = col(r, "Required Level", "Required Level (1-4)", "Level");
      return { roleId: rid(r), title: title(r), skill: col(r, "Skill"), requiredLevel: parseLevel(raw), raw };
    }),
    roleComps: compRows.filter((r) => title(r) && col(r, "Competency")).map((r) => {
      const raw = col(r, "Required Level", "Required Level (1-4)", "Level");
      return { roleId: rid(r), title: title(r), competency: col(r, "Competency"), requiredLevel: parseLevel(raw), raw };
    }),
  };
}

/** Parse the framework workbook (Skills Taxonomy + Competency Dictionary). Null if neither sheet is found. */
export function parseCfWorkbook(sheets: Sheet[]): CfTables | null {
  const tax = findSheet(sheets, [/taxonomy/i], ["Domain", "Skill"]) ?? [];
  const dict = findSheet(sheets, [/dictionary/i], ["Competency", "Definition"]) ?? findSheet(sheets, [/dictionary/i], ["Competency"]) ?? [];
  if (!tax.length && !dict.length) return null;
  const statementCols = (r: Record<string, string>) => Object.keys(r).filter((h) => /statement|behaviou?r|indicator|descriptor/i.test(h));
  return {
    taxonomy: tax.filter((r) => col(r, "Skill")).map((r) => ({
      domain: col(r, "Domain"), skill: col(r, "Skill"), domainDefinition: col(r, "Domain Definition", "Definition"),
      criticality: /^C[1-4]$/i.test(col(r, "Criticality")) ? col(r, "Criticality").toUpperCase() : undefined,
    })),
    dictionary: dict.filter((r) => col(r, "Competency")).map((r) => {
      const definition = col(r, "Definition", "Description");
      return {
        competency: col(r, "Competency"), definition, category: col(r, "Category", "Type", "Cluster"),
        statements: statementCols(r).map((h) => r[h]).filter(Boolean).slice(0, 3),
        criticality: /^C[1-4]$/i.test(col(r, "Criticality")) ? col(r, "Criticality").toUpperCase() : undefined,
        status: definition ? "valid" as const : "missing definition" as const,
      };
    }),
  };
}

export function jdStats(t: JdTables): JdStats {
  const roles = new Set([...t.summary.map((r) => r.roleId || r.title), ...t.roleSkills.map((r) => r.roleId || r.title), ...t.roleComps.map((r) => r.roleId || r.title)]);
  return {
    jdsParsed: roles.size,
    skillRequirements: t.roleSkills.length,
    distinctSkills: new Set(t.roleSkills.map((r) => canonKey(r.skill))).size,
    competencyRequirements: t.roleComps.length,
    distinctCompetencies: new Set(t.roleComps.map((r) => canonKey(r.competency))).size,
    levelIssues: t.roleSkills.filter((r) => r.requiredLevel == null).length + t.roleComps.filter((r) => r.requiredLevel == null).length,
  };
}

export function cfStats(t: CfTables): CfStats {
  return {
    domains: new Set(t.taxonomy.map((r) => r.domain).filter(Boolean)).size,
    skills: new Set(t.taxonomy.map((r) => canonKey(r.skill))).size,
    competencies: t.dictionary.length,
    missingDefinitions: t.dictionary.filter((r) => r.status === "missing definition").length,
  };
}

/** Exact BRD confirmation line for the framework workbook. */
export const cfDetectedLine = (s: CfStats) => `${s.domains} domains · ${s.skills} skills · ${s.competencies} competencies detected`;
export const jdParsedLine = (s: JdStats) => `${s.jdsParsed} JDs parsed · ${s.skillRequirements} skill requirements · ${s.distinctSkills} distinct skills`;

/** Edit distance (small strings) — probable-alias detection. */
export function editDistance(a: string, b: string): number {
  if (a === b) return 0;
  const m = a.length, n = b.length;
  if (Math.abs(m - n) > 3) return 99;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    for (let j = 1; j <= n; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[n];
}

// Flag types and their resolutions (BRD v2.1 §6.3).
export const FLAG_OPTIONS: Record<string, string[]> = {
  new: [tx("Add as new"), tx("Map to existing"), tx("Ignore")],
  alias: [tx("Merge into existing"), tx("Keep separate")],
  level: [tx("Set L1"), tx("Set L2"), tx("Set L3"), tx("Set L4")],
  vs: [tx("Keep as skill"), tx("Fold into competency")],
  definition: [tx("Add definition")],
};
export const FLAG_KIND_LABEL: Record<string, string> = {
  new: tx("New skill"), alias: tx("Probable alias"), level: tx("Missing required level"), vs: tx("Skill-vs-competency overlap"), definition: tx("Missing definition"),
};

export const UNCATEGORISED = "Uncategorised";
export const PLACEHOLDER_DEFINITION = "Definition to be confirmed by the framework owner.";
export const placeholderStatement = (n: number) => `Behavioural statement ${n} — to be completed by the framework owner.`;

/** Framework version helpers: "v3.2" → { major: 3, minor: 2 }. */
export function parseVersion(v: string | null | undefined): { major: number; minor: number } {
  const m = String(v || "").match(/^v(\d+)(?:\.(\d+))?/);
  return m ? { major: Number(m[1]), minor: m[2] ? Number(m[2]) : 0 } : { major: 0, minor: 0 };
}
export const nextMinor = (v: string) => { const p = parseVersion(v); return `v${p.major || 1}.${p.minor + 1}`; };
export const nextMajor = (v: string) => `v${parseVersion(v).major + 1}`;
/** Header label: "v1 (draft)" while Draft, "v3" once locked. */
export const versionLabel = (v: string | null | undefined, status: string | null | undefined) => (v ? (status === "locked" ? v : `${v} (draft)`) : "—");

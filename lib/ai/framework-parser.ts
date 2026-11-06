// AI framework ingestion (BRD §6.2): parse Job Descriptions and the competency framework into
// the canonical structure. Uses the real Claude API via lib/ai/provider. Every output is a draft
// the framework owner reviews before lock (human-confirmation gate).
import "server-only";
import { completeJson } from "@/lib/ai/provider";
import type { JdTables } from "@/lib/framework/tables";

export interface ParsedSkill {
  name: string;
  requiredLevel: number | null; // 1..4; null = not stated in the JD (flagged, never defaulted — decision 9)
  domain: string | null;
  criticality?: string | null; // from the framework file's Criticality column, when present
}
export interface ParsedRole {
  title: string;
  department: string | null;
  jobLevel: string | null;
  type: string | null; // Frontline | Specialist | Supervisor | Leader
  skills: ParsedSkill[];
  competencies: { name: string; requiredLevel: number | null }[];
  roleId?: string | null;
}
export interface ParsedJD {
  roles: ParsedRole[];
  domains: { name: string; knowledgeArea: string | null; criticality: string | null }[];
  flags: { item: string; issue: string; kind: "new" | "alias" | "level" | "vs"; options: string[] }[];
}

const LEVEL_GUIDE =
  "Proficiency levels: 1=Awareness (aware, needs guidance), 2=Working (applies with support), " +
  "3=Practitioner (works independently), 4=Expert (leads and coaches).";

/** Organisation strategic context (BRD §7.1, v2.0) — scoping context only, never a priority lane. */
export interface StrategicContext { vision?: string | null; goals?: string | null; priorities?: string | null; standards?: string[] }

function contextBlock(ctx?: StrategicContext): string {
  if (!ctx) return "";
  const lines = [
    ctx.vision && `Vision: ${ctx.vision}`,
    ctx.goals && `Strategic goals: ${ctx.goals}`,
    ctx.priorities && `Transformation priorities: ${ctx.priorities}`,
    ctx.standards?.length && `Regulatory / standards: ${ctx.standards.join(", ")}`,
  ].filter(Boolean);
  if (!lines.length) return "";
  return `\nORGANISATION STRATEGIC CONTEXT (use only to scope and name skills sensibly — e.g. recognise standards-driven skills; do NOT invent skills the JDs don't require and do NOT change required levels because of it):\n${lines.join("\n")}\n`;
}

export async function parseJobDescriptions(jdText: string, ctx?: StrategicContext): Promise<ParsedJD> {
  const prompt = `You are ingesting job descriptions for a Training Needs Analysis. From the JD text below, extract the role architecture.

${LEVEL_GUIDE}
${contextBlock(ctx)}
Rules:
- One entry per ROLE (not per person). Reconcile duplicate role titles to one canonical title. Keep the role's own ID if the JD states one.
- Canonicalise skill names: collapse synonyms/abbreviations to one clear name (e.g. "Sr. SW Engg" and "Senior Software Engineer" are the same).
- For every role-skill pair give the required level 1-4 the JD states or clearly implies. If the JD gives no level for a skill or competency, return null — never guess a default.
- Do NOT assign domains: the domain taxonomy is owned by the client (return "domain": null and an empty "domains" array).
- Add a "flags" array for anything you could not confidently map: kind "new" (skill not clearly placeable), "alias" (likely a synonym of another), "level" (required level not stated), "vs" (unclear whether skill or competency). Each flag: {item, issue, kind, options:[...]}.

Return JSON exactly:
{
  "roles": [{"roleId": "..."|null, "title": "...", "department": "..."|null, "jobLevel": "..."|null, "type": "Frontline|Specialist|Supervisor|Leader"|null,
             "skills": [{"name": "...", "requiredLevel": 1-4|null, "domain": null}],
             "competencies": [{"name": "...", "requiredLevel": 1-4|null}]}],
  "domains": [],
  "flags": [{"item": "...", "issue": "...", "kind": "new|alias|level|vs", "options": ["..."]}]
}

JOB DESCRIPTIONS:
"""
${jdText.slice(0, 40000)}
"""`;

  const parsed = await completeJson<ParsedJD>(prompt, { effort: "high", maxTokens: 12000, step: "JD parsing" });
  // Defensive defaults.
  parsed.roles = (parsed.roles || []).map((r) => ({
    ...r,
    skills: (r.skills || []).filter((s) => s?.name).map((s) => ({ name: s.name, requiredLevel: levelOrNull(s.requiredLevel), domain: null })),
    competencies: (r.competencies || []).filter((c) => c?.name).map((c) => ({ name: c.name, requiredLevel: levelOrNull(c.requiredLevel) })),
  }));
  parsed.domains = parsed.domains || [];
  parsed.flags = parsed.flags || [];
  return parsed;
}

export interface ParsedCompetency {
  name: string;
  definition: string | null;
  category: string | null;
  requiredLevel: number;
  criticality?: string | null; // from the framework file, when present
  statements: string[]; // behavioural statements
}

export async function parseCompetencyFramework(text: string): Promise<ParsedCompetency[]> {
  const prompt = `Parse the client's competency framework below into a canonical structure.

${LEVEL_GUIDE}

For each competency return: name, a short definition, a category (Core | Behavioural | Leadership | Technical), a required level 1-4, and its behavioural statements (aim for 3). Return JSON:
{ "competencies": [{"name":"...","definition":"..."|null,"category":"..."|null,"requiredLevel":1-4,"statements":["...","...","..."]}] }

COMPETENCY FRAMEWORK:
"""
${text.slice(0, 30000)}
"""`;
  const res = await completeJson<{ competencies: ParsedCompetency[] }>(prompt, { effort: "medium", maxTokens: 8000, step: "Skill canonicalisation" });
  return (res.competencies || []).filter((c) => c?.name).map((c) => ({
    name: c.name,
    definition: c.definition || null,
    category: c.category || null,
    requiredLevel: clampLevel(c.requiredLevel),
    statements: (c.statements || []).slice(0, 5),
  }));
}

/** A stated level 1–4, else null (missing levels are flagged, not defaulted — decision 9). */
function levelOrNull(n: unknown): number | null {
  const v = Math.round(Number(n));
  return Number.isFinite(v) && v >= 1 && v <= 4 && n !== null && n !== "" ? v : null;
}

/** AI-parsed JDs as the same three tables the structured JD workbook yields (BRD v2.1 §6.2). */
export function toJdTables(parsed: ParsedJD): JdTables {
  const t: JdTables = { summary: [], roleSkills: [], roleComps: [] };
  for (const r of parsed.roles || []) {
    const roleId = (r.roleId || "").trim() || r.title;
    t.summary.push({ roleId, title: r.title, department: r.department || "", level: r.jobLevel || "" });
    r.skills.forEach((s) => t.roleSkills.push({ roleId, title: r.title, skill: s.name, requiredLevel: s.requiredLevel, raw: s.requiredLevel == null ? "" : String(s.requiredLevel) }));
    r.competencies.forEach((c) => t.roleComps.push({ roleId, title: r.title, competency: c.name, requiredLevel: c.requiredLevel, raw: c.requiredLevel == null ? "" : String(c.requiredLevel) }));
  }
  return t;
}

function clampLevel(n: unknown): number {
  const v = Math.round(Number(n) || 3);
  return Math.max(1, Math.min(4, v));
}

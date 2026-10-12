// AI framework ingestion (BRD §6.2): parse Job Descriptions and the competency framework into
// the canonical structure. Uses the real Claude API via lib/ai/provider. Every output is a draft
// the framework owner reviews before lock (human-confirmation gate).
import "server-only";
import { completeJson } from "@/lib/ai/provider";

export interface ParsedSkill {
  name: string;
  requiredLevel: number; // 1..4
  domain: string | null;
  criticality?: string | null; // from the framework file's Criticality column, when present
}
export interface ParsedRole {
  title: string;
  department: string | null;
  jobLevel: string | null;
  type: string | null; // Frontline | Specialist | Supervisor | Leader
  skills: ParsedSkill[];
  competencies: { name: string; requiredLevel: number }[];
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
- One entry per ROLE (not per person). Reconcile duplicate role titles to one canonical title.
- Canonicalise skill names: collapse synonyms/abbreviations to one clear name (e.g. "Sr. SW Engg" and "Senior Software Engineer" are the same).
- For every role-skill pair give a required level 1-4. For competencies (behavioural, e.g. Communication, Decision Making) give a required level 1-4.
- Group skills into DOMAINS (knowledge areas) using clear technical groupings; a skill has exactly one domain.
- Add a "flags" array for anything you could not confidently map: kind "new" (skill not clearly placeable), "alias" (likely a synonym of another), "level" (required level not stated), "vs" (unclear whether skill or competency). Each flag: {item, issue, kind, options:[...]}.

Return JSON exactly:
{
  "roles": [{"title": "...", "department": "..."|null, "jobLevel": "..."|null, "type": "Frontline|Specialist|Supervisor|Leader"|null,
             "skills": [{"name": "...", "requiredLevel": 1-4, "domain": "..."}],
             "competencies": [{"name": "...", "requiredLevel": 1-4}]}],
  "domains": [{"name": "...", "knowledgeArea": "..."|null, "criticality": "C1|C2|C3|C4"|null}],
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
    skills: (r.skills || []).filter((s) => s?.name).map((s) => ({ name: s.name, requiredLevel: clampLevel(s.requiredLevel), domain: s.domain || null })),
    competencies: (r.competencies || []).filter((c) => c?.name).map((c) => ({ name: c.name, requiredLevel: clampLevel(c.requiredLevel) })),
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

function clampLevel(n: unknown): number {
  const v = Math.round(Number(n) || 3);
  return Math.max(1, Math.min(4, v));
}

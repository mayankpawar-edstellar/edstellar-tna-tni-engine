// Composed employee field set (BRD v2.1 §6.1 / §7.1) — the single definition used by the setup
// wizard (Fields step + Review), the employee importer (mapping targets, manual entry) and the
// dry-run / apply routes (every field marked Required is checked). Pure + client-safe.
//
// Composition: Core (the §6.1 required set incl. Full name and Job role) → Model (operating-model
// rules) → Industry template (non-AI fields only) → accepted AI-proposed fields → Custom fields.
// Optional standard attributes (employment type, team, …) are importer targets but are not listed
// in the setup field set. AI-proposed template fields are NOT in the set until the admin accepts
// them; accepted ones are stored as CustomFieldDef rows with source "AI-proposed".
import { IND_TEMPLATES, type Requirement } from "@/lib/setup-templates";

export type DataType = "text" | "number" | "date" | "picklist";

export interface OrgFieldDef {
  name: string;
  requirement: Requirement;
  source?: string; // "Custom" | "AI-proposed"
  dataType?: string;
  options?: string[];
}

export interface ImportField {
  key: string; // canonical row key: employeeCode … or "x:<name>" for extended attributes
  label: string;
  req: Requirement;
  src: string; // Core | Model: … | Industry: … | AI-proposed | Custom | Standard
  kind: "core" | "ext";
  dataType: DataType;
  options?: string[];
  /** Listed in the setup Fields step (false for optional standard attributes). */
  inSetup: boolean;
  removable?: boolean; // custom + accepted AI fields
  ai?: boolean;
  ci?: number; // index into the custom/AI list (setup removal)
}

export const SKIP = "_skip";
export const UNMAPPED_LABEL = "— unmapped —";
export const extKey = (name: string) => "x:" + name;
export const isExtKey = (k: string) => k.startsWith("x:");

// Core fields (§6.1 table). Full name + Employee ID are the hard minimum for a row to import.
const CORE: [string, string, Requirement][] = [
  ["employeeCode", "Employee ID", "Required"],
  ["fullName", "Full name", "Required"],
  ["workEmail", "Work email", "Required"],
  ["department", "Department", "Required"],
  ["jobRole", "Job role / title", "Required"],
  ["jobLevel", "Job level / band", "Required"],
  ["manager", "Reporting manager", "Required"],
  ["consent", "Consent flag", "Required"],
];
// Optional standard attributes (§6.1) — importer targets, not shown in the setup field set.
const STANDARD: [string, string, DataType][] = [
  ["employmentType", "Employment type", "text"],
  ["team", "Team", "text"],
  ["availableTrainingDays", "Available training days", "number"],
  [extKey("Date of joining"), "Date of joining", "date"],
  [extKey("Certifications held"), "Certifications held", "text"],
  [extKey("Prior training history"), "Prior training history", "text"],
];

/** AI-proposed template fields for an industry (never in the set until accepted). */
export function aiProposals(industry: string): { name: string; requirement: Requirement }[] {
  return (IND_TEMPLATES[industry] || []).filter((t) => t[2] === "ai").map((t) => ({ name: t[0], requirement: t[1] }));
}

const norm = (s: string) => s.trim().toLowerCase();

export function composeImportFields(industry: string, model: string, defs: OrgFieldDef[] = []): ImportField[] {
  const out: ImportField[] = [];
  const has = (label: string) => out.some((f) => norm(f.label) === norm(label));
  const push = (f: ImportField) => { if (!has(f.label)) out.push(f); };
  CORE.forEach(([key, label, req]) => push({ key, label, req, src: "Core", kind: "core", dataType: "text", inSetup: true }));
  const m = model === "Matrix" ? "matrix" : model === "Single-site" ? "single-site" : "multi-site";
  if (model === "Single-site") {
    push({ key: "businessUnit", label: "Business Unit", req: "Conditional", src: "Model: single-site", kind: "core", dataType: "text", inSetup: true });
  } else {
    push({ key: "businessUnit", label: "Business Unit", req: "Required", src: "Model: " + m, kind: "core", dataType: "text", inSetup: true });
    push({ key: "location", label: "Location / Site", req: "Required", src: "Model: " + m, kind: "core", dataType: "text", inSetup: true });
  }
  // Secondary (dotted-line) manager: Required under Matrix; an optional target elsewhere.
  push({ key: "secondaryManager", label: "Secondary (dotted-line) manager", req: model === "Matrix" ? "Required" : "Optional", src: model === "Matrix" ? "Model: matrix" : "Standard", kind: "core", dataType: "text", inSetup: model === "Matrix" });
  (IND_TEMPLATES[industry] || []).filter((t) => t[2] !== "ai").forEach(([name, req]) =>
    push({ key: extKey(name), label: name, req, src: "Industry: " + industry, kind: "ext", dataType: "text", inSetup: true }));
  defs.forEach((d, i) => {
    const ai = d.source === "AI-proposed";
    push({
      key: extKey(d.name.trim()), label: d.name.trim(), req: d.requirement, src: ai ? "AI-proposed" : "Custom", kind: "ext",
      dataType: (["text", "number", "date", "picklist"].includes(d.dataType || "") ? d.dataType : "text") as DataType,
      options: d.options?.length ? d.options : undefined, inSetup: true, removable: true, ai, ci: i,
    });
  });
  STANDARD.forEach(([key, label, dataType]) => push({ key, label, req: "Optional", src: "Standard", kind: isExtKey(key) ? "ext" : "core", dataType, inSetup: false }));
  return out;
}

/** Keys of every Required field — what the dry-run checks on each row. */
export const requiredKeys = (fields: ImportField[]) => fields.filter((f) => f.req === "Required").map((f) => f.key);

// --------------------------------------------------------------------------- synonyms (data)
/** Built-in header synonym dictionary (target key → header spellings). Extended per tenant by
 *  OrgSettings.synonyms (same shape; a tenant key may also be a field label). */
export const SYNONYMS: Record<string, string[]> = {
  employeeCode: ["employee id", "emp id", "empid", "emp no", "emp no.", "emp number", "employee no", "employee number", "employee code", "staff id", "staff no", "worker id", "personnel number", "id"],
  fullName: ["full name", "fullname", "name", "employee name", "emp name", "staff name", "worker name"],
  workEmail: ["work email", "email", "email id", "email address", "e-mail", "official email", "office email", "work e-mail"],
  department: ["department", "dept", "dept.", "department name", "function"],
  businessUnit: ["business unit", "bu", "division", "business"],
  jobRole: ["job role", "job title", "role", "designation", "title", "position", "job role / title"],
  jobLevel: ["job level", "level", "grade", "band", "job band", "job grade", "job level / band", "job level / grade / band", "career level"],
  manager: ["reporting manager", "manager", "reports to", "manager id", "manager email", "line manager", "supervisor", "manager employee id", "reporting manager id"],
  secondaryManager: ["secondary manager", "dotted line manager", "dotted-line manager", "secondary (dotted-line) manager", "matrix manager", "functional manager", "secondary reporting manager"],
  consent: ["consent", "consent flag", "consent given", "data consent", "gdpr consent"],
  location: ["location", "site", "location / site", "office", "work location", "plant"],
  team: ["team", "team name", "squad"],
  employmentType: ["employment type", "worker type", "employee type", "contract type"],
  availableTrainingDays: ["available training days", "training days", "capacity"],
};

const normHeader = (h: string) => h.toLowerCase().replace(/[_.]+/g, " ").replace(/\s+/g, " ").trim();

/** Auto-match one header to a target key among `fields`, or SKIP. */
export function autoMapHeader(header: string, fields: ImportField[], tenant: Record<string, string[]> = {}): string {
  const h = normHeader(header);
  const keys = new Set(fields.map((f) => f.key));
  // 1) exact field label (covers template / custom fields, e.g. "Clinical grade").
  const byLabel = fields.find((f) => normHeader(f.label) === h);
  if (byLabel) return byLabel.key;
  // 2) tenant synonyms, then built-ins.
  const lookup = (k: string) => {
    for (const [target, list] of Object.entries(tenant)) {
      const key = keys.has(target) ? target : fields.find((f) => norm(f.label) === norm(target))?.key;
      if (key && list.some((s) => normHeader(s) === k)) return key;
    }
    for (const [target, list] of Object.entries(SYNONYMS)) if (keys.has(target) && list.includes(k)) return target;
    return undefined;
  };
  const hit = lookup(h);
  if (hit) return hit;
  // 3) nested HRIS keys (org.department, contact.email): fall back to the last path segment.
  if (header.includes(".")) {
    const leaf = normHeader(header.split(".").pop() || "");
    if (leaf && leaf !== "id") return lookup(leaf) || SKIP;
  }
  return SKIP;
}

/** Map every header; a target is used once (the first matching column wins, later ones unmapped). */
export function autoMapAll(headers: string[], fields: ImportField[], tenant: Record<string, string[]> = {}, preset: Record<string, string> = {}): Record<string, string> {
  const used = new Set<string>();
  const out: Record<string, string> = {};
  for (const h of headers) {
    const fromPreset = preset[h] && (preset[h] === SKIP || fields.some((f) => f.key === preset[h])) ? preset[h] : undefined;
    let t = fromPreset || autoMapHeader(h, fields, tenant);
    if (t !== SKIP && used.has(t)) t = SKIP;
    if (t !== SKIP) used.add(t);
    out[h] = t;
  }
  return out;
}

/** Mapping problems that block Continue: unmapped Required fields and fields mapped twice. */
export function mappingProblems(mapping: Record<string, string>, fields: ImportField[], opts: { consentFromConnector?: boolean } = {}): { unmappedRequired: string[]; duplicates: string[] } {
  const counts = new Map<string, number>();
  Object.values(mapping).forEach((t) => { if (t && t !== SKIP) counts.set(t, (counts.get(t) || 0) + 1); });
  const label = (k: string) => fields.find((f) => f.key === k)?.label || k;
  const unmappedRequired = fields
    .filter((f) => f.req === "Required" && !counts.has(f.key) && !(f.key === "consent" && opts.consentFromConnector))
    .map((f) => f.label);
  const duplicates = [...counts.entries()].filter(([, n]) => n > 1).map(([k]) => label(k));
  return { unmappedRequired, duplicates };
}

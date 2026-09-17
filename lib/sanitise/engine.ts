// Data sanitisation rule engine (BRD §7.2) + Data Context Meter (readiness score).
// Pure logic: takes raw employee rows mapped to canonical fields and produces a dry-run
// (every proposed change, before it is applied), an issue summary, cleaned rows, and the meter.
// Rules are the categories from the BRD table: format normalisation, canonicalisation,
// deduplication, completeness, validity/referential integrity, PII/consent.

export type RuleAction = "auto" | "review" | "flag";

export interface CanonRow {
  employeeCode?: string;
  fullName?: string;
  workEmail?: string;
  department?: string;
  businessUnit?: string;
  jobRole?: string;
  jobLevel?: string;
  manager?: string; // id or email of reporting manager
  consent?: string | boolean;
  employmentType?: string;
  location?: string;
  team?: string;
  [k: string]: unknown;
}

export interface DryRunItem {
  row: number; // 1-based row index
  field: string;
  before: string;
  after: string;
  rule: string;
  act: RuleAction;
}

export interface IssueSummary {
  type: string;
  n: number;
  ex: string;
}

export interface ContextMeter {
  completeness: number; // 0..100
  validity: number;
  duplication: number;
  consent: number;
  score: number;
  band: "Ready" | "Review" | "Not ready";
}

export interface CleanRow extends CanonRow {
  _row: number;
  _duplicate?: boolean;
  _issues: string[];
}

export interface SanitiseResult {
  cleaned: CleanRow[];
  dryRun: DryRunItem[];
  issues: IssueSummary[];
  meter: ContextMeter;
  stats: { parsed: number; autoCleaned: number; needReview: number; duplicates: number };
}

const REQUIRED: (keyof CanonRow)[] = [
  "employeeCode", "fullName", "workEmail", "department", "jobRole", "jobLevel", "manager", "consent",
];

// Small built-in title-canonicalisation map (extended by AI/tenant rules later).
const TITLE_CANON: Record<string, string> = {
  "sr. sw engg": "Senior Software Engineer",
  "sr sw engineer": "Senior Software Engineer",
  "sw engg": "Software Engineer",
  "asst manager": "Assistant Manager",
  "sr. manager": "Senior Manager",
};

function s(v: unknown): string {
  return typeof v === "string" ? v : v == null ? "" : String(v);
}
function normWhitespace(v: string): string {
  return v.replace(/\s+/g, " ").trim();
}
function titleCase(v: string): string {
  return v.replace(/\w\S*/g, (t) => t.charAt(0).toUpperCase() + t.slice(1).toLowerCase());
}
function parseConsent(v: unknown): boolean {
  const t = s(v).trim().toLowerCase();
  return t === "true" || t === "yes" || t === "y" || t === "1";
}

export interface SanitiseContext {
  validLevels?: string[]; // job-level band codes from setup
  existingCodes?: string[]; // already-imported employee codes (for referential/manager resolution)
}

export function sanitise(rows: CanonRow[], ctx: SanitiseContext = {}): SanitiseResult {
  const dryRun: DryRunItem[] = [];
  const cleaned: CleanRow[] = [];
  const validLevels = (ctx.validLevels || []).map((l) => l.toUpperCase());
  const seenCodes = new Set<string>();
  const seenEmails = new Set<string>();

  // First pass: build the set of codes present (for manager referential checks).
  const codeSet = new Set<string>([...(ctx.existingCodes || [])]);
  const emailSet = new Set<string>();
  rows.forEach((r) => {
    const c = normWhitespace(s(r.employeeCode));
    if (c) codeSet.add(c);
    const e = s(r.workEmail).trim().toLowerCase();
    if (e) emailSet.add(e);
  });

  rows.forEach((raw, i) => {
    const rowNum = i + 1;
    const issues: string[] = [];
    const out: CleanRow = { _row: rowNum, _issues: issues };

    // --- Format normalisation (auto) ---
    const record = (field: keyof CanonRow, before: string, after: string, rule: string, act: RuleAction) => {
      if (before !== after) dryRun.push({ row: rowNum, field: String(field), before: before || "(blank)", after, rule, act });
      return after;
    };

    out.employeeCode = record("employeeCode", s(raw.employeeCode), normWhitespace(s(raw.employeeCode)), "Trim + collapse", "auto");
    out.fullName = record("fullName", s(raw.fullName), normWhitespace(s(raw.fullName)), "Trim + collapse", "auto");
    const emailBefore = s(raw.workEmail);
    out.workEmail = record("workEmail", emailBefore, normWhitespace(emailBefore).toLowerCase(), "Email normalisation", "auto");
    const deptBefore = s(raw.department);
    out.department = record("department", deptBefore, titleCase(normWhitespace(deptBefore)), "Trim + title case", "auto");

    // --- Canonicalisation (review) — job title synonyms ---
    const roleTrim = normWhitespace(s(raw.jobRole));
    const canonKey = roleTrim.toLowerCase();
    const canon = TITLE_CANON[canonKey];
    out.jobRole = canon ? record("jobRole", roleTrim, canon, "Job-title canonicalisation", "review") : roleTrim;

    out.businessUnit = normWhitespace(s(raw.businessUnit)) || undefined;
    out.location = normWhitespace(s(raw.location)) || undefined;
    out.team = normWhitespace(s(raw.team)) || undefined;
    out.employmentType = normWhitespace(s(raw.employmentType)) || undefined;

    // Job level: uppercase; validity check against bands.
    const levelRaw = normWhitespace(s(raw.jobLevel)).toUpperCase();
    out.jobLevel = record("jobLevel", s(raw.jobLevel), levelRaw, "Level normalisation", "auto");
    if (levelRaw && validLevels.length && !validLevels.includes(levelRaw)) {
      issues.push("Invalid / unknown value");
      dryRun.push({ row: rowNum, field: "jobLevel", before: levelRaw, after: "— not in band list —", rule: "Validity check", act: "flag" });
    }

    out.manager = normWhitespace(s(raw.manager)) || undefined;

    // Consent.
    const consentBool = parseConsent(raw.consent);
    out.consent = consentBool;
    if (!consentBool) {
      issues.push("PII / consent");
      dryRun.push({ row: rowNum, field: "consent", before: s(raw.consent) || "(blank)", after: "excluded from individual analysis", rule: "Consent handling", act: "flag" });
    }

    // --- Completeness (flag) ---
    REQUIRED.forEach((f) => {
      const val = f === "consent" ? String(out.consent) : s(out[f]);
      if (!val || val === "undefined") {
        issues.push("Missing required field");
        dryRun.push({ row: rowNum, field: String(f), before: "(blank)", after: "— required —", rule: `Missing ${String(f)}`, act: "flag" });
      }
    });

    // --- Deduplication (review) ---
    const code = s(out.employeeCode);
    const email = s(out.workEmail);
    if ((code && seenCodes.has(code)) || (email && seenEmails.has(email))) {
      out._duplicate = true;
      issues.push("Duplicate record");
      dryRun.push({ row: rowNum, field: "employeeCode", before: code || email, after: "merge duplicate record", rule: "Record deduplication", act: "review" });
    }
    if (code) seenCodes.add(code);
    if (email) seenEmails.add(email);

    // --- Referential integrity (flag) — manager must resolve ---
    const mgr = s(out.manager);
    if (mgr) {
      const found = codeSet.has(mgr) || emailSet.has(mgr.toLowerCase());
      if (!found) {
        issues.push("Referential integrity");
        dryRun.push({ row: rowNum, field: "manager", before: mgr, after: "manager not found", rule: "Referential integrity", act: "flag" });
      }
    }

    cleaned.push(out);
  });

  // --- Issue summary ---
  const issueTypes = ["Missing required field", "Invalid / unknown value", "Duplicate record", "Referential integrity", "PII / consent"];
  const exemplar: Record<string, string> = {
    "Missing required field": "Department blank",
    "Invalid / unknown value": "Grade not in band list",
    "Duplicate record": "Same Employee ID twice",
    "Referential integrity": "Manager ID not found",
    "PII / consent": "Consent flag = false",
  };
  const issues: IssueSummary[] = issueTypes
    .map((type) => ({ type, n: cleaned.filter((r) => r._issues.includes(type)).length, ex: exemplar[type] }))
    .filter((x) => x.n > 0);

  // --- Data Context Meter (BRD §7.2) ---
  const total = cleaned.length || 1;
  const reqCells = total * REQUIRED.length;
  let filled = 0;
  cleaned.forEach((r) => REQUIRED.forEach((f) => {
    const v = f === "consent" ? String(r.consent) : s(r[f]);
    if (v && v !== "undefined" && v !== "false") filled++;
    else if (f === "consent" && r.consent === false) filled++; // consent present (even if false)
  }));
  const completeness = Math.round((filled / reqCells) * 100);
  const validRows = cleaned.filter((r) => !r._issues.some((x) => x === "Invalid / unknown value" || x === "Referential integrity")).length;
  const validity = Math.round((validRows / total) * 100);
  const dupes = cleaned.filter((r) => r._duplicate).length;
  const duplication = Math.round((1 - dupes / total) * 100);
  const consentCount = cleaned.filter((r) => r.consent === true).length;
  const consent = Math.round((consentCount / total) * 100);
  const score = Math.round(completeness * 0.35 + validity * 0.3 + consent * 0.2 + duplication * 0.15);
  const band: ContextMeter["band"] = score >= 85 ? "Ready" : score >= 60 ? "Review" : "Not ready";

  const needReview = cleaned.filter((r) => r._issues.length > 0).length;
  return {
    cleaned,
    dryRun,
    issues,
    meter: { completeness, validity, duplication, consent, score, band },
    stats: { parsed: cleaned.length, autoCleaned: cleaned.length - needReview, needReview, duplicates: dupes },
  };
}

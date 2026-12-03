// Data sanitisation rule engine (BRD §7.2) + Data Context Meter (readiness score).
// Pure logic: takes raw employee rows mapped to canonical fields and produces a dry-run
// (every proposed change, before it is applied), an issue summary, cleaned rows, and the meter.
// Rules are the categories from the BRD table: format normalisation, canonicalisation,
// deduplication, completeness, validity/referential integrity, PII/consent.
//
// v2.1 row rules (decision 9): the only hard minimum is Employee ID + full name. Every other row
// imports — a missing or invalid value is left BLANK (never defaulted), listed in the row's
// problems (stored as Employee.issuesJson) and, when the field is Required, the row is excluded
// from assessment until fixed. Dispositions: Auto (applied + audited), Review (Accept / Skip —
// department alias, duplicate merge), Flag (cannot be fixed by a rule).
import { tx } from "@/lib/i18n/config";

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
  secondaryManager?: string; // matrix: dotted-line manager (id or email)
  consent?: string | boolean;
  employmentType?: string;
  location?: string;
  team?: string;
  availableTrainingDays?: string | number;
  _row?: number; // spreadsheet row number (carried from the file)
  [k: string]: unknown; // "x:<name>" extended / custom attributes
}

export interface DryRunItem {
  row: number; // spreadsheet row number
  field: string;
  before: string;
  after: string;
  rule: string;
  act: RuleAction;
}

/** A Review item needing Accept / Skip (sent back to Apply as decisions[id]). */
export interface ReviewItem {
  id: string;
  row: number;
  kind: "alias" | "duplicate";
  field: string;
  before: string;
  after: string;
  note: string;
}
export type Decision = "accept" | "skip";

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
  /** Not written as its own record: merged into / skipped in favour of an earlier row. */
  _duplicate?: boolean;
  /** Missing Employee ID or full name — cannot be imported. */
  _rejected?: boolean;
  _issues: string[]; // categories
  _problems: string[]; // human-readable, per field ("Missing: Work email", "Invalid Job level / band: L9")
  _excluded: boolean; // a Required value is missing or invalid → excludedFromAssessment
  _invalid?: string[]; // keys whose value failed validation (blanked)
}

export interface ProblemRow { row: number; code: string; name: string; problems: string[]; rejected?: boolean }

export interface SanitiseResult {
  cleaned: CleanRow[];
  dryRun: DryRunItem[];
  reviews: ReviewItem[];
  issues: IssueSummary[];
  problems: ProblemRow[];
  meter: ContextMeter;
  stats: { parsed: number; clean: number; needReview: number; duplicates: number; rejected: number; excluded: number; autoCleaned: number };
}

export interface FieldSpec { key: string; label: string; dataType?: string; options?: string[] }

export interface SanitiseContext {
  validLevels?: string[]; // job-level band codes from setup
  existingCodes?: string[]; // already-imported employee codes (for referential/manager resolution)
  existingEmails?: string[];
  /** Keys of every field marked Required in setup (composed set). Defaults to the §6.1 core set. */
  required?: string[];
  /** Labels, data types and pick-list options for messages and validity checks. */
  fields?: FieldSpec[];
  /** Known departments (org lists) used as canonical spellings for alias review. */
  departments?: string[];
  /** Accept / Skip decisions for Review items, keyed by ReviewItem.id. */
  decisions?: Record<string, Decision>;
}

export const DEFAULT_REQUIRED = ["employeeCode", "fullName", "workEmail", "department", "jobRole", "jobLevel", "manager", "consent"];

// Small built-in title-canonicalisation map (extended by AI/tenant rules later). Auto per §7.2.
const TITLE_CANON: Record<string, string> = {
  "sr. sw engg": "Senior Software Engineer",
  "sr sw engineer": "Senior Software Engineer",
  "sw engg": "Software Engineer",
  "asst manager": "Assistant Manager",
  "sr. manager": "Senior Manager",
};

// The top of the hierarchy legitimately has no manager (§6.1): flagged, but still assessed.
const NOT_EXCLUDING = new Set(["manager", "secondaryManager"]);
const LABEL: Record<string, string> = {
  employeeCode: tx("Employee ID"), fullName: tx("Full name"), workEmail: tx("Work email"), department: tx("Department"), businessUnit: tx("Business Unit"),
  jobRole: tx("Job role / title"), jobLevel: tx("Job level / band"), manager: tx("Reporting manager"), secondaryManager: tx("Secondary (dotted-line) manager"),
  consent: tx("Consent flag"), location: tx("Location / Site"), team: tx("Team"), employmentType: tx("Employment type"), availableTrainingDays: tx("Available training days"),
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
const CONSENT_YES = new Set(["true", "yes", "y", "1", "given", "granted", "consented"]);
const CONSENT_NO = new Set(["false", "no", "n", "0", "withdrawn", "refused", "declined", "not given"]);
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
// Department alias key: case, punctuation and "&"/"and" insensitive.
const aliasKey = (v: string) => v.toLowerCase().replace(/&/g, " and ").replace(/[^a-z0-9]+/g, " ").replace(/\band\b/g, "").replace(/\s+/g, "");

/** Required keys (beyond the Employee ID + name minimum) that are blank on a row. */
function missingRequired(r: CanonRow, required: string[]): string[] {
  return required.filter((f) => f !== "employeeCode" && f !== "fullName" && (f === "consent" ? r.consent === undefined : !s(r[f])));
}

/** Excel date serial or a parseable date → ISO yyyy-mm-dd, else null. */
function toIsoDate(v: string): string | null {
  if (/^\d{1,6}(\.\d+)?$/.test(v)) {
    const n = Number(v);
    if (n >= 1 && n < 80000) return new Date(Math.round((n - 25569) * 86400000)).toISOString().slice(0, 10);
    return null;
  }
  const t = Date.parse(v);
  return Number.isFinite(t) ? new Date(t).toISOString().slice(0, 10) : null;
}

export function sanitise(rows: CanonRow[], ctx: SanitiseContext = {}): SanitiseResult {
  const dryRun: DryRunItem[] = [];
  const reviews: ReviewItem[] = [];
  const cleaned: CleanRow[] = [];
  const validLevels = new Map((ctx.validLevels || []).map((l) => [l.toUpperCase(), l]));
  const required = (ctx.required?.length ? ctx.required : DEFAULT_REQUIRED).filter((k, i, a) => a.indexOf(k) === i);
  const spec = new Map((ctx.fields || []).map((f) => [f.key, f]));
  const label = (k: string) => spec.get(k)?.label || LABEL[k] || (k.startsWith("x:") ? k.slice(2) : k);
  const decisions = ctx.decisions || {};

  // First pass: codes and emails present (for manager referential checks).
  const codeSet = new Set<string>([...(ctx.existingCodes || [])]);
  const emailSet = new Set<string>((ctx.existingEmails || []).map((e) => e.toLowerCase()));
  rows.forEach((r) => {
    const c = normWhitespace(s(r.employeeCode));
    if (c) codeSet.add(c);
    const e = normWhitespace(s(r.workEmail)).toLowerCase();
    if (e) emailSet.add(e);
  });

  // Canonical department spellings: org list first, then the most frequent spelling in the file.
  const deptCanon = new Map<string, string>();
  (ctx.departments || []).forEach((d) => { const k = aliasKey(d); if (k && !deptCanon.has(k)) deptCanon.set(k, d); });
  const freq = new Map<string, Map<string, number>>();
  rows.forEach((r) => {
    const d = titleCase(normWhitespace(s(r.department)));
    if (!d) return;
    const k = aliasKey(d);
    const m = freq.get(k) || new Map<string, number>();
    m.set(d, (m.get(d) || 0) + 1); freq.set(k, m);
  });
  freq.forEach((m, k) => { if (!deptCanon.has(k)) deptCanon.set(k, [...m.entries()].sort((a, b) => b[1] - a[1])[0][0]); });

  const firstByCode = new Map<string, CleanRow>();
  const firstByEmail = new Map<string, CleanRow>();

  rows.forEach((raw, i) => {
    const rowNum = typeof raw._row === "number" && raw._row > 0 ? raw._row : i + 1;
    const issues: string[] = [];
    const problems: string[] = [];
    const out: CleanRow = { _row: rowNum, _issues: issues, _problems: problems, _excluded: false };
    const invalid = new Set<string>();

    const record = (field: string, before: string, after: string, rule: string, act: RuleAction) => {
      if (before !== after) dryRun.push({ row: rowNum, field, before: before || "(blank)", after: after || "(blank)", rule, act });
      return after;
    };
    const flagInvalid = (field: string, value: string, why: string) => {
      invalid.add(field);
      if (!issues.includes(tx("Invalid / unknown value"))) issues.push(tx("Invalid / unknown value"));
      problems.push(`Invalid ${label(field)}: ${value}${why ? ` (${why})` : ""}`);
      dryRun.push({ row: rowNum, field, before: value, after: tx("(blank) — flagged"), rule: tx("Validity check"), act: "flag" });
    };

    // --- Format normalisation (auto) ---
    out.employeeCode = record("employeeCode", s(raw.employeeCode), normWhitespace(s(raw.employeeCode)), tx("Trim + collapse"), "auto") || undefined;
    out.fullName = record("fullName", s(raw.fullName), normWhitespace(s(raw.fullName)), tx("Trim + collapse"), "auto") || undefined;
    const emailBefore = s(raw.workEmail);
    const email = record("workEmail", emailBefore, normWhitespace(emailBefore).toLowerCase(), tx("Email normalisation"), "auto");
    if (email && !EMAIL_RE.test(email)) flagInvalid("workEmail", email, tx("not an email address"));
    else out.workEmail = email || undefined;

    const deptBefore = s(raw.department);
    let dept = record("department", deptBefore, titleCase(normWhitespace(deptBefore)), tx("Trim + title case"), "auto");
    // --- Canonicalisation (review) — department alias to a canonical spelling ---
    if (dept) {
      const canon = deptCanon.get(aliasKey(dept));
      if (canon && canon !== dept) {
        const id = `${rowNum}:department`;
        reviews.push({ id, row: rowNum, kind: "alias", field: "department", before: dept, after: canon, note: tx("Department alias → canonical name") });
        dryRun.push({ row: rowNum, field: "department", before: dept, after: canon, rule: tx("Department alias"), act: "review" });
        if (decisions[id] === "accept") dept = canon;
      }
    }
    out.department = dept || undefined;

    // Job-title canonicalisation (auto per §7.2 dispositions).
    const roleTrim = normWhitespace(s(raw.jobRole));
    const canonRole = TITLE_CANON[roleTrim.toLowerCase()];
    out.jobRole = (canonRole ? record("jobRole", roleTrim, canonRole, tx("Job-title canonicalisation"), "auto") : roleTrim) || undefined;

    out.businessUnit = normWhitespace(s(raw.businessUnit)) || undefined;
    out.location = normWhitespace(s(raw.location)) || undefined;
    out.team = normWhitespace(s(raw.team)) || undefined;
    out.employmentType = normWhitespace(s(raw.employmentType)) || undefined;
    const days = normWhitespace(s(raw.availableTrainingDays));
    if (days) {
      if (/^\d+(\.\d+)?$/.test(days)) out.availableTrainingDays = String(Math.round(Number(days)));
      else flagInvalid("availableTrainingDays", days, tx("not a number"));
    }

    // Job level: must match a setup band. Unknown values are blanked + flagged, never written as-is.
    const levelRaw = normWhitespace(s(raw.jobLevel));
    if (levelRaw) {
      const hit = validLevels.size ? validLevels.get(levelRaw.toUpperCase()) : levelRaw.toUpperCase();
      if (hit) out.jobLevel = record("jobLevel", s(raw.jobLevel), hit, tx("Level normalisation"), "auto");
      else flagInvalid("jobLevel", levelRaw, tx("not a band defined in setup"));
    }

    out.manager = normWhitespace(s(raw.manager)) || undefined;
    out.secondaryManager = normWhitespace(s(raw.secondaryManager)) || undefined;

    // Consent: blank = missing (Required); recognised no = false (excluded from individual analysis).
    const consentRaw = normWhitespace(s(raw.consent)).toLowerCase();
    if (consentRaw) {
      if (CONSENT_YES.has(consentRaw)) out.consent = true;
      else if (CONSENT_NO.has(consentRaw)) {
        out.consent = false;
        issues.push(tx("PII / consent"));
        problems.push(tx("Consent not given — excluded from individual analysis"));
        dryRun.push({ row: rowNum, field: "consent", before: s(raw.consent), after: tx("excluded from individual analysis"), rule: tx("Consent handling"), act: "flag" });
      } else flagInvalid("consent", s(raw.consent), tx("expected yes / no"));
    }

    // Extended / custom attributes (x:<name>): typed validation for custom fields.
    for (const [k, v] of Object.entries(raw)) {
      if (!k.startsWith("x:")) continue;
      const val = normWhitespace(s(v));
      if (!val) continue;
      const f = spec.get(k);
      if (f?.dataType === "number" && !/^-?\d+(\.\d+)?$/.test(val.replace(/,/g, ""))) { flagInvalid(k, val, tx("not a number")); continue; }
      if (f?.dataType === "date") { const iso = toIsoDate(val); if (!iso) { flagInvalid(k, val, tx("not a date")); continue; } out[k] = iso; continue; }
      if (f?.dataType === "picklist" && f.options?.length) {
        const opt = f.options.find((o) => o.toLowerCase() === val.toLowerCase());
        if (!opt) { flagInvalid(k, val, `not one of ${f.options.join(" / ")}`); continue; }
        out[k] = opt; continue;
      }
      out[k] = val;
    }

    // --- Hard minimum: Employee ID + full name ---
    if (!out.employeeCode || !out.fullName) {
      out._rejected = true;
      issues.push(tx("Missing required field"));
      problems.push(`Cannot import — ${[!out.employeeCode && tx("Employee ID"), !out.fullName && tx("Full name")].filter(Boolean).join(" and ")} missing (the minimum for a record)`);
    }

    // --- Completeness (flag): every field marked Required in setup ---
    out._invalid = [...invalid];
    const missing = missingRequired(out, required).filter((f) => !invalid.has(f));
    missing.forEach((f) => dryRun.push({ row: rowNum, field: f, before: "(blank)", after: tx("— required —"), rule: `Missing ${label(f)}`, act: "flag" }));
    if (missing.length) {
      if (!issues.includes(tx("Missing required field"))) issues.push(tx("Missing required field"));
      problems.push(`Missing: ${missing.map(label).join(", ")}`);
    }

    // --- Deduplication (review: Accept = merge into the first record, Skip = keep separate / ignore) ---
    const code = s(out.employeeCode);
    const mail = s(out.workEmail);
    const prior = (code && firstByCode.get(code)) || (mail && firstByEmail.get(mail)) || null;
    if (prior && !out._rejected) {
      const sameCode = !!code && prior.employeeCode === code;
      const id = `${rowNum}:duplicate`;
      reviews.push({ id, row: rowNum, kind: "duplicate", field: sameCode ? "employeeCode" : "workEmail", before: sameCode ? code : mail, after: `merge into row ${prior._row}`, note: sameCode ? tx("Same Employee ID as an earlier row") : tx("Same work email as an earlier row") });
      dryRun.push({ row: rowNum, field: sameCode ? "employeeCode" : "workEmail", before: code || mail, after: `merge into row ${prior._row}`, rule: tx("Record deduplication"), act: "review" });
      issues.push(tx("Duplicate record"));
      const d = decisions[id];
      // Undecided: a repeated Employee ID can't be two records → merge; an email-only match stays separate.
      const merge = d === "accept" || (d === undefined && sameCode);
      problems.push(merge ? `Duplicate of row ${prior._row} — merged into it` : sameCode ? `Duplicate of row ${prior._row} — skipped` : `Same work email as row ${prior._row} — kept as a separate record`);
      if (merge) {
        out._duplicate = true;
        for (const [k, v] of Object.entries(out)) {
          if (k.startsWith("_") || v === undefined || v === "") continue;
          if (prior[k] === undefined || prior[k] === "") prior[k] = v;
        }
      } else if (sameCode) {
        out._duplicate = true; // Skip on a repeated ID: the later row is ignored (explicit choice).
      }
    }
    if (code && !firstByCode.has(code) && !out._rejected) firstByCode.set(code, out);
    if (mail && !firstByEmail.has(mail) && !out._rejected) firstByEmail.set(mail, out);

    // --- Referential integrity (flag) — managers must resolve to a record ---
    for (const f of ["manager", "secondaryManager"] as const) {
      const m = s(out[f]);
      if (!m) continue;
      if (m === code || m.toLowerCase() === mail) {
        if (!issues.includes(tx("Referential integrity"))) issues.push(tx("Referential integrity"));
        problems.push(`${label(f)} is the employee themself: ${m}`);
        dryRun.push({ row: rowNum, field: f, before: m, after: tx("self-reference — not linked"), rule: tx("Referential integrity"), act: "flag" });
        continue;
      }
      if (!codeSet.has(m) && !emailSet.has(m.toLowerCase())) {
        if (!issues.includes(tx("Referential integrity"))) issues.push(tx("Referential integrity"));
        problems.push(`${label(f)} not found: ${m}`);
        dryRun.push({ row: rowNum, field: f, before: m, after: tx("manager not found"), rule: tx("Referential integrity"), act: "flag" });
      }
    }

    cleaned.push(out);
  });

  // Duplicate-merge decisions fill blanks on the first record: refresh its missing list, then
  // decide exclusion (a Required value other than the manager link is missing or invalid).
  const reqSet = new Set(required);
  for (const r of cleaned) {
    if (r._duplicate) { // reported on the kept row
      r._problems = r._problems.filter((p) => !p.startsWith("Missing: "));
      r._issues = r._issues.filter((i) => i !== "Missing required field");
      continue;
    }
    if (r._rejected) continue;
    const inv = new Set(r._invalid || []);
    const nowMissing = missingRequired(r, required).filter((f) => !inv.has(f));
    const idx = r._problems.findIndex((p) => p.startsWith("Missing: "));
    if (idx >= 0) {
      if (nowMissing.length) r._problems[idx] = `Missing: ${nowMissing.map(label).join(", ")}`;
      else {
        r._problems.splice(idx, 1);
        const ii = r._issues.indexOf("Missing required field");
        if (ii >= 0) r._issues.splice(ii, 1);
      }
    }
    r._excluded = [...nowMissing, ...inv].some((f) => reqSet.has(f) && !NOT_EXCLUDING.has(f));
  }

  // --- Issue summary ---
  const issueTypes = [tx("Missing required field"), tx("Invalid / unknown value"), tx("Duplicate record"), tx("Referential integrity"), tx("PII / consent")];
  const exemplar: Record<string, string> = {
    "Missing required field": tx("Department blank"),
    "Invalid / unknown value": tx("Job level not a setup band"),
    "Duplicate record": tx("Same Employee ID twice"),
    "Referential integrity": tx("Manager ID not found"),
    "PII / consent": tx("Consent flag = no"),
  };
  const issues: IssueSummary[] = issueTypes
    .map((type) => ({ type, n: cleaned.filter((r) => r._issues.includes(type)).length, ex: exemplar[type] }))
    .filter((x) => x.n > 0);

  const meter = computeMeter(cleaned, required);
  const problems: ProblemRow[] = cleaned
    .filter((r) => r._problems.length > 0)
    .map((r) => ({ row: r._row, code: s(r.employeeCode), name: s(r.fullName), problems: r._problems, rejected: r._rejected || undefined }));
  const needReview = cleaned.filter((r) => r._problems.length > 0).length;
  const dupes = cleaned.filter((r) => r._duplicate).length;
  return {
    cleaned,
    dryRun,
    reviews,
    issues,
    problems,
    meter,
    stats: {
      parsed: cleaned.length,
      clean: cleaned.length - needReview,
      needReview,
      duplicates: dupes,
      rejected: cleaned.filter((r) => r._rejected).length,
      excluded: cleaned.filter((r) => r._excluded && !r._duplicate).length,
      autoCleaned: cleaned.length - needReview, // legacy alias of `clean`
    },
  };
}

/** Data Context Meter (§7.2): completeness = share of Required cells populated; validity = share of
 *  rows passing enum / range / referential checks; duplication = share not collapsed; consent =
 *  consented share. Score 0–100; Ready ≥ 85, Review 60–84, Not ready < 60. Computed, never fixed. */
export function computeMeter(cleaned: CleanRow[], required: string[] = DEFAULT_REQUIRED): ContextMeter {
  const total = cleaned.length;
  if (!total) return { completeness: 0, validity: 0, duplication: 0, consent: 0, score: 0, band: "Not ready" };
  let filled = 0;
  cleaned.forEach((r) => required.forEach((f) => {
    if (f === "consent" ? r.consent !== undefined : s(r[f])) filled++;
  }));
  const completeness = Math.round((filled / (total * (required.length || 1))) * 100);
  const validRows = cleaned.filter((r) => !r._issues.some((x) => x === "Invalid / unknown value" || x === "Referential integrity")).length;
  const validity = Math.round((validRows / total) * 100);
  const dupes = cleaned.filter((r) => r._duplicate).length;
  const duplication = Math.round((1 - dupes / total) * 100);
  const consent = Math.round((cleaned.filter((r) => r.consent === true).length / total) * 100);
  const score = Math.round(completeness * 0.35 + validity * 0.3 + consent * 0.2 + duplication * 0.15);
  const band: ContextMeter["band"] = score >= 85 ? "Ready" : score >= 60 ? "Review" : "Not ready";
  return { completeness, validity, duplication, consent, score, band };
}

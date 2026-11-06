// Delta preview for re-imports and HRIS re-syncs: what a run would add, change, or leave behind,
// compared with the employee records already in the cycle. Keyed on Employee ID.
import type { CleanRow } from "@/lib/sanitise/engine";

export interface ExistingEmp {
  employeeCode: string; fullName: string; workEmail: string | null; department: string | null; jobRole: string | null; jobLevel: string | null;
  businessUnit: string | null; location: string | null; active: boolean;
}
export interface Delta {
  created: number;
  updated: number;
  unchanged: number;
  missing: number; // active records in the cycle that this source no longer contains (leavers)
  activeExisting: number;
  changes: { code: string; name: string; fields: string[] }[];
  missingSample: { code: string; name: string }[];
  /** Employee IDs the run would add (first 200) — the re-import confirmation lists them. */
  createdSample: { code: string; name: string }[];
  /** Set when the source's IDs look like a different format from the stored ones (e.g. 00123 vs 123). */
  idMismatch: { emailMatches: number; looseMatches: number; examples: { incoming: string; existing: string; name: string }[] } | null;
}

/** Deactivating more than this share of active employees in one sync needs explicit confirmation. */
export const MASS_DEACTIVATION_SHARE = 0.2;
export const isMassDeactivation = (missing: number, activeExisting: number) =>
  activeExisting > 0 && missing / activeExisting > MASS_DEACTIVATION_SHARE;

// "EMP-00123", "emp00123" and "123" all reduce to "123"; codes without digits compare case/punctuation-blind.
const looseCode = (c: string) => {
  const digits = c.replace(/\D/g, "");
  return digits ? digits.replace(/^0+(?=\d)/, "") : c.toLowerCase().replace(/[^a-z]/g, "");
};

/** v2.1 (decision 9): the only hard minimum is Employee ID + full name. Any other non-duplicate row
 *  is written — blanks and flags included — so nothing is silently dropped. */
export const isWritable = (r: CleanRow) =>
  !r._duplicate && !r._rejected && !!(r.employeeCode && r.fullName);

const FIELDS = ["fullName", "workEmail", "department", "jobRole", "jobLevel", "businessUnit", "location"] as const;

/** `provided` = canonical keys the source carries (mapped columns). A provided field that is blank
 *  counts as a change (the master is replaced); an absent one never does (it is kept as-is). */
export function computeDelta(rows: CleanRow[], existing: ExistingEmp[], provided?: Set<string>): Delta {
  const byCode = new Map(existing.map((e) => [e.employeeCode, e]));
  const incoming = new Set<string>();
  const d: Delta = { created: 0, updated: 0, unchanged: 0, missing: 0, activeExisting: existing.filter((e) => e.active).length, changes: [], missingSample: [], createdSample: [], idMismatch: null };
  const newRows: CleanRow[] = [];
  for (const r of rows) {
    // Any row naming an existing ID keeps that person (not a removal), even if it can't be written.
    if (r.employeeCode) incoming.add(r.employeeCode);
    if (!isWritable(r)) continue;
    const code = r.employeeCode!;
    const e = byCode.get(code);
    if (!e) { d.created++; newRows.push(r); if (d.createdSample.length < 200) d.createdSample.push({ code, name: r.fullName || "" }); continue; }
    const carried = (f: (typeof FIELDS)[number]) => (provided ? provided.has(f) : r[f] !== undefined);
    const fields: string[] = FIELDS.filter((f) => carried(f) && (r[f] ?? "") !== ((e[f] as string | null) ?? ""));
    if (!e.active) fields.push("reactivated");
    if (fields.length) { d.updated++; if (d.changes.length < 200) d.changes.push({ code: e.employeeCode, name: e.fullName, fields }); }
    else d.unchanged++;
  }
  for (const e of existing) {
    if (e.active && !incoming.has(e.employeeCode)) { d.missing++; if (d.missingSample.length < 200) d.missingSample.push({ code: e.employeeCode, name: e.fullName }); }
  }
  // ID-format check: most "new" rows are really existing people under a differently written ID.
  if (d.created > 0 && d.missing > 0) {
    const missing = existing.filter((e) => e.active && !incoming.has(e.employeeCode));
    const byEmail = new Map(missing.map((e) => [(e.workEmail || "").toLowerCase(), e]));
    const byLoose = new Map(missing.map((e) => [looseCode(e.employeeCode), e]));
    let emailMatches = 0, looseMatches = 0;
    const examples: NonNullable<Delta["idMismatch"]>["examples"] = [];
    for (const r of newRows) {
      const byMail = byEmail.get((r.workEmail || "").toLowerCase());
      const byId = byLoose.get(looseCode(r.employeeCode!));
      if (byMail) emailMatches++;
      if (byId) looseMatches++;
      const hit = byMail || byId;
      if (hit && examples.length < 5) examples.push({ incoming: r.employeeCode!, existing: hit.employeeCode, name: hit.fullName });
    }
    // Flag when a meaningful share of the "new" rows map onto people already on file.
    if (Math.max(emailMatches, looseMatches) >= Math.max(3, d.created * 0.3)) d.idMismatch = { emailMatches, looseMatches, examples };
  }
  return d;
}

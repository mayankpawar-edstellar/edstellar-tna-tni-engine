// Server-side import context + readiness (BRD v2.1 §6.1 / §7.2). One place that composes the
// org's field set from setup (so the dry-run and apply check every Required field), lists the
// setup bands and the departments / BUs / sites / teams taken from applied data, recomputes the
// Data Context Meter from the APPLIED employee master, and answers the hub gate:
// all three sources Applied + meter Ready (or an acknowledged Review).
import "server-only";
import { prisma } from "@/lib/db/prisma";
import { parseSettings } from "@/lib/rules";
import { composeImportFields, requiredKeys, type ImportField, type OrgFieldDef } from "@/lib/sanitise/fields";
import { sanitise, type CanonRow, type ContextMeter } from "@/lib/sanitise/engine";

export const IMPORT_SOURCES = ["employeeMaster", "jd", "competencyFramework"] as const;

export interface ImportContext {
  fields: ImportField[];
  required: string[];
  bands: { code: string; name: string }[];
  synonyms: Record<string, string[]>;
  lists: { departments: string[]; businessUnits: string[]; sites: string[]; teams: string[] };
}

const parseOptions = (j: string | null): string[] | undefined => {
  if (!j) return undefined;
  try { const v = JSON.parse(j); return Array.isArray(v) ? v.map(String) : undefined; } catch { return undefined; }
};

export async function orgFieldDefs(organisationId: string): Promise<OrgFieldDef[]> {
  const defs = await prisma.customFieldDef.findMany({ where: { organisationId }, orderBy: { createdAt: "asc" } });
  return defs.map((d) => ({ name: d.name, requirement: d.requirement as OrgFieldDef["requirement"], source: d.source, dataType: d.dataType, options: parseOptions(d.optionsJson) }));
}

const distinct = (xs: (string | null)[]) => [...new Set(xs.filter((x): x is string => !!x && !!x.trim()))].sort((a, b) => a.localeCompare(b));

export async function loadImportContext(org: { id: string; industry: string | null; sector: string | null; operatingModel: string | null; structureType: string | null; settingsJson: string | null }): Promise<ImportContext> {
  const fields = composeImportFields(org.industry || org.sector || "", org.operatingModel || org.structureType || "Multi-site", await orgFieldDefs(org.id));
  const bands = await prisma.jobLevelBand.findMany({ where: { organisationId: org.id }, orderBy: { rank: "asc" }, select: { code: true, name: true } });
  const emps = await prisma.employee.findMany({ where: { organisationId: org.id, active: true }, select: { department: true, businessUnit: true, location: true, team: true } });
  return {
    fields,
    required: requiredKeys(fields),
    bands,
    synonyms: parseSettings(org.settingsJson).synonyms || {},
    lists: {
      departments: distinct(emps.map((e) => e.department)),
      businessUnits: distinct(emps.map((e) => e.businessUnit)),
      sites: distinct(emps.map((e) => e.location)),
      teams: distinct(emps.map((e) => e.team)),
    },
  };
}

/** Data Context Meter recomputed from the applied (active) employee master. */
export async function appliedMeter(organisationId: string, ctx: ImportContext): Promise<ContextMeter | null> {
  const emps = await prisma.employee.findMany({
    where: { organisationId, active: true },
    select: {
      employeeCode: true, fullName: true, workEmail: true, department: true, businessUnit: true, jobRole: true, jobLevel: true,
      consent: true, location: true, team: true, employmentType: true, extendedJson: true, issuesJson: true,
      manager: { select: { employeeCode: true } }, secondaryManager: { select: { employeeCode: true } },
    },
  });
  if (!emps.length) return null;
  const rows: CanonRow[] = emps.map((e, i) => {
    let ext: Record<string, unknown> = {};
    try { ext = e.extendedJson ? JSON.parse(e.extendedJson) : {}; } catch { ext = {}; }
    // A consent "no" is stored as false; a never-captured consent is flagged in issuesJson.
    const consentMissing = (e.issuesJson || "").includes("Consent flag");
    return {
      _row: i + 1,
      employeeCode: e.employeeCode, fullName: e.fullName, workEmail: e.workEmail ?? "", department: e.department ?? "",
      businessUnit: e.businessUnit ?? "", jobRole: e.jobRole ?? "", jobLevel: e.jobLevel ?? "", location: e.location ?? "",
      team: e.team ?? "", employmentType: e.employmentType ?? "",
      manager: e.manager?.employeeCode ?? "", secondaryManager: e.secondaryManager?.employeeCode ?? "",
      consent: consentMissing && !e.consent ? "" : e.consent ? "yes" : "no",
      ...Object.fromEntries(Object.entries(ext).map(([k, v]) => ["x:" + k, v])),
    };
  });
  return sanitise(rows, { validLevels: ctx.bands.map((b) => b.code), required: ctx.required, fields: ctx.fields }).meter;
}

export interface ImportReadiness {
  sources: Record<(typeof IMPORT_SOURCES)[number], string>;
  applied: number; // of 3
  meter: ContextMeter | null;
  acknowledged: boolean; // a Review meter acknowledged by the Programme Admin
  ready: boolean; // all three Applied and meter Ready / acknowledged Review
  reason: string | null;
}

/** The hub gate (§6.1): "N of 3 sources ready" + Data Context Meter Ready or acknowledged Review.
 *  Exported so the framework build route can enforce the same gate server-side. */
export async function importReadiness(org: Parameters<typeof loadImportContext>[0], ctx?: ImportContext): Promise<ImportReadiness> {
  const batches = await prisma.importBatch.findMany({ where: { organisationId: org.id } });
  const sources = Object.fromEntries(IMPORT_SOURCES.map((s) => [s, batches.find((b) => b.source === s)?.status || "not_started"])) as ImportReadiness["sources"];
  const applied = IMPORT_SOURCES.filter((s) => sources[s] === "applied").length;
  const meter = await appliedMeter(org.id, ctx || (await loadImportContext(org)));
  const emp = batches.find((b) => b.source === "employeeMaster");
  let stats: { meterAck?: { score: number } } = {};
  try { stats = emp?.statsJson ? JSON.parse(emp.statsJson) : {}; } catch { stats = {}; }
  // An acknowledgement holds only for the score it was given on (a later apply resets it).
  const acknowledged = !!(meter && meter.band === "Review" && stats.meterAck && stats.meterAck.score === meter.score);
  const meterOk = !!meter && (meter.band === "Ready" || acknowledged);
  const reason = applied < 3
    ? `${3 - applied} source${3 - applied === 1 ? "" : "s"} still to apply`
    : !meter ? "No employees applied yet"
    : meter.band === "Not ready" ? `Data Context Meter is Not ready (${meter.score}%) — fix the flagged records and re-import`
    : !meterOk ? `Data Context Meter is in Review (${meter.score}%) — acknowledge it to continue`
    : null;
  return { sources, applied, meter, acknowledged, ready: applied === 3 && meterOk, reason };
}

/** Manual entry corrects single records: blanks on a row whose Employee ID is already on file are
 *  filled from the stored record before validation, so a correction does not wipe (or flag) the
 *  fields the admin left empty. File and HRIS rows are never filled — they replace the master. */
export async function fillFromExisting(organisationId: string, rows: CanonRow[]): Promise<CanonRow[]> {
  const codes = rows.map((r) => String(r.employeeCode ?? "").trim()).filter(Boolean);
  if (!codes.length) return rows;
  const emps = await prisma.employee.findMany({
    where: { organisationId, employeeCode: { in: codes } },
    select: {
      employeeCode: true, fullName: true, workEmail: true, department: true, businessUnit: true, jobRole: true, jobLevel: true,
      consent: true, location: true, team: true, employmentType: true, extendedJson: true,
      manager: { select: { employeeCode: true } }, secondaryManager: { select: { employeeCode: true } },
    },
  });
  const byCode = new Map(emps.map((e) => [e.employeeCode, e]));
  return rows.map((r) => {
    const e = byCode.get(String(r.employeeCode ?? "").trim());
    if (!e) return r;
    let ext: Record<string, unknown> = {};
    try { ext = e.extendedJson ? JSON.parse(e.extendedJson) : {}; } catch { ext = {}; }
    const stored: CanonRow = {
      fullName: e.fullName, workEmail: e.workEmail ?? "", department: e.department ?? "", businessUnit: e.businessUnit ?? "",
      jobRole: e.jobRole ?? "", jobLevel: e.jobLevel ?? "", location: e.location ?? "", team: e.team ?? "", employmentType: e.employmentType ?? "",
      manager: e.manager?.employeeCode ?? "", secondaryManager: e.secondaryManager?.employeeCode ?? "",
      ...Object.fromEntries(Object.entries(ext).map(([k, v]) => ["x:" + k, v])),
    };
    const out: CanonRow = { ...r };
    for (const [k, v] of Object.entries(stored)) {
      const cur = out[k];
      if ((cur === undefined || cur === null || String(cur).trim() === "") && v !== "" && v != null) out[k] = v;
    }
    return out;
  });
}

// The three framework sources (BRD v2.1 §6.1/§6.2): employee master, JD tables and the framework
// workbook — their status, parsed tables and the Data Context Meter that gates the build.
import "server-only";
import { promises as fs } from "fs";
import { prisma } from "@/lib/db/prisma";
import { readWorkbook } from "@/lib/framework/workbook";
import { parseJdWorkbook, parseCfWorkbook, jdStats, cfStats, type JdTables, type CfTables, type JdStats, type CfStats } from "@/lib/framework/tables";

export interface SourceBatch<T, S> {
  status: string; // not_started | in_progress | applied
  fileName: string | null;
  method: string | null;
  tables: T | null;
  stats: S | null;
  mode: "structured" | "ai" | null;
  appliedAt: string | null;
  /** AI path: still parsing in the background. */
  parsing: boolean;
  /** AI path: flags the parser raised (routed to the flag queue at build). */
  aiFlags: { item: string; issue: string; kind: "new" | "alias" | "level" | "vs"; options: string[] }[];
}
export interface Meter { band: "Ready" | "Review" | "Not ready"; score: number }
export interface Sources {
  employee: { applied: boolean; count: number; meter: Meter | null };
  jd: SourceBatch<JdTables, JdStats>;
  cf: SourceBatch<CfTables, CfStats>;
}

interface StoredStats { tables?: unknown; stats?: unknown; mode?: "structured" | "ai"; meter?: Meter; appliedAt?: string; parsing?: boolean; aiFlags?: SourceBatch<unknown, unknown>["aiFlags"] }
export const readStats = (json: string | null | undefined): StoredStats => { try { return json ? JSON.parse(json) : {}; } catch { return {}; } };

/** Re-read an older upload that predates stored tables. */
async function tablesFromFile(filePath: string | null, fileName: string | null, kind: "jd" | "cf") {
  if (!filePath) return null;
  try {
    const sheets = readWorkbook(await fs.readFile(filePath), fileName || filePath);
    if (!sheets) return null;
    return kind === "jd" ? parseJdWorkbook(sheets) : parseCfWorkbook(sheets);
  } catch { return null; }
}

export async function loadSources(organisationId: string): Promise<Sources> {
  const [batches, count] = await Promise.all([
    prisma.importBatch.findMany({ where: { organisationId } }),
    prisma.employee.count({ where: { organisationId, active: true } }),
  ]);
  const emp = batches.find((b) => b.source === "employeeMaster");
  const empStats = readStats(emp?.statsJson);
  const one = async <T, S>(source: string, kind: "jd" | "cf"): Promise<SourceBatch<T, S>> => {
    const b = batches.find((x) => x.source === source);
    if (!b) return { status: "not_started", fileName: null, method: null, tables: null, stats: null, mode: null, appliedAt: null, parsing: false, aiFlags: [] };
    const st = readStats(b.statsJson);
    let tables: unknown = st.tables ?? null;
    if (!tables) tables = await tablesFromFile(b.filePath, b.fileName, kind);
    const stats = tables ? ((kind === "jd" ? jdStats(tables as JdTables) : cfStats(tables as CfTables)) as S) : null;
    return { status: b.status, fileName: b.fileName, method: b.method, tables: (tables as T) ?? null, stats, mode: st.mode ?? (tables ? "structured" : null), appliedAt: st.appliedAt ?? null, parsing: !!st.parsing && !tables, aiFlags: st.aiFlags ?? [] };
  };
  return {
    // Seeded / provisioned populations have no import batch — their employees count as applied.
    employee: { applied: emp ? emp.status === "applied" : count > 0, count, meter: empStats.meter ?? null },
    jd: await one<JdTables, JdStats>("jd", "jd"),
    cf: await one<CfTables, CfStats>("competencyFramework", "cf"),
  };
}

/**
 * Build gate (BRD v2.1 §6.1/§6.2): setup complete, all three sources applied, and the Data
 * Context Meter Ready or an acknowledged Review. Returns the blocking message, or null.
 */
export function buildGate(setupComplete: boolean, s: Sources, acknowledgedReview: boolean): { error: string; needsAck?: boolean } | null {
  if (!setupComplete) return { error: "Complete organisation setup first." };
  const missing = [
    !s.employee.applied && "the employee master",
    s.jd.status !== "applied" && "the job descriptions",
    s.cf.status !== "applied" && "the competency framework",
  ].filter(Boolean) as string[];
  if (missing.length) return { error: `Apply all three sources in Data Import first — still to apply: ${missing.join(", ")}.` };
  if (!s.jd.tables || !s.jd.tables.roleSkills.length) return { error: "The applied job descriptions have no role → skill requirements. Re-upload the JD workbook." };
  const band = s.employee.meter?.band;
  if (band === "Not ready") return { error: `The Data Context Meter is Not ready (${s.employee.meter!.score}%). Fix the employee data in Data Import before building the framework.` };
  if (band === "Review" && !acknowledgedReview) return { error: `The Data Context Meter is at Review (${s.employee.meter!.score}%). Acknowledge the review to continue.`, needsAck: true };
  return null;
}

/** Version note naming the sources, e.g. "Built from JDs.xlsx (76 JDs), Framework.xlsx and the employee master (1,200 employees)". */
export function sourceNote(s: Sources): string {
  const jd = `${s.jd.fileName || "job descriptions"} (${s.jd.stats?.jdsParsed ?? 0} JDs${s.jd.mode === "ai" ? ", AI-parsed" : ""})`;
  const cf = s.cf.fileName || "the competency framework";
  return `Built from ${jd}, ${cf} and the employee master (${s.employee.count.toLocaleString()} employees)`;
}

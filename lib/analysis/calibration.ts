// Rating calibration engine (BRD §6.4b, v1.9). Department Heads review the ratings their
// managers submitted and either send them back or record an attributed adjustment. This module
// builds the department calibration queue (exception-based, non-blocking) and the HR oversight
// view. Writes happen in /api/calibration; the gap engine reads calibrations for effective levels.
import "server-only";
import { prisma } from "@/lib/db/prisma";
import { getRoleInstrument } from "@/lib/survey/instrument";
import type { SessionUser } from "@/lib/auth/session";
import { employeeScopeWhere } from "@/lib/auth/scope";
import { getOrgSettings } from "@/lib/settings";
import { DEFAULT_SETTINGS, type OrgSettings } from "@/lib/rules";
import { tx } from "@/lib/i18n/config";

export interface CalibrationRecord {
  action: "calibrate" | "send_back";
  calibratedLevel: number | null;
  originalLevel: number;
  reason: string | null;
  byName: string;
  when: string;
}

export interface CalRow {
  employeeId: string;
  employeeName: string;
  department: string;
  role: string;
  managerName: string;
  itemType: "skill" | "competency";
  itemKey: string;
  name: string;
  self: number | null;
  manager: number; // the manager's original rating
  required: number;
  flag: boolean;
  why: string; // exception reason (empty when not flagged)
  delta: number | null; // self − manager (original)
  calibration: CalibrationRecord | null;
}

export interface CalibrationQueue {
  rows: CalRow[];
  employees: string[]; // everyone in scope (for the employee filter)
  awaiting: { name: string; manager: string }[];
  counts: { flagged: number; calibrated: number; sentBack: number; awaiting: number };
}

export const CAL_REASON = {
  combined: tx("Large shortfall + self/manager disagree"),
  shortfall: tx("Rated well below required"),
  disagree: tx("Self/manager disagree"),
} as const;

/**
 * Exception rules (BRD §6.4b, v2.1; thresholds from OrgSettings.calibration):
 *  - large shortfall: required − manager ≥ shortfall (1.5) → "Rated well below required";
 *  - disagreement: |self − manager| ≥ disagree (1.0) → "Self/manager disagree" (decision 6), or
 *    ≥ combinedDelta (0.5) together with a large shortfall → "Large shortfall + self/manager disagree".
 */
export function calException(self: number | null, manager: number, required: number, rules: OrgSettings["calibration"] = DEFAULT_SETTINGS.calibration): { flag: boolean; why: string } {
  const r1 = (n: number) => Math.round(n * 10) / 10; // ratings are half-steps; avoid float noise
  const d = self != null ? r1(Math.abs(self - manager)) : 0;
  const gap = r1(required - manager);
  const shortfall = gap >= rules.shortfall;
  if (shortfall && self != null && d >= rules.combinedDelta) return { flag: true, why: CAL_REASON.combined };
  if (shortfall) return { flag: true, why: CAL_REASON.shortfall };
  if (self != null && d >= rules.disagree) return { flag: true, why: CAL_REASON.disagree };
  return { flag: false, why: "" };
}

function when(d: Date): string {
  return d.toLocaleDateString("en-GB", { day: "2-digit", month: "short" }) + ", " + d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
}

/** The Department Head's calibration queue, scoped to their department. */
export async function calibrationQueue(
  user: SessionUser,
  organisationId: string,
  opts: { all?: boolean; employeeId?: string } = {}
): Promise<CalibrationQueue> {
  const scope = await employeeScopeWhere(user);
  const employees = await prisma.employee.findMany({
    where: { AND: [{ organisationId, active: true }, scope] },
    include: { manager: true },
    orderBy: { fullName: "asc" },
  });
  const empById = new Map(employees.map((e) => [e.id, e]));
  const survey = await prisma.survey.findFirst({ where: { organisationId }, orderBy: { createdAt: "desc" } });
  const employeesList = employees.map((e) => e.fullName);
  if (!survey) return { rows: [], employees: employeesList, awaiting: [], counts: { flagged: 0, calibrated: 0, sentBack: 0, awaiting: 0 } };
  const rules = (await getOrgSettings(organisationId)).calibration;

  const responses = await prisma.surveyResponse.findMany({
    where: { surveyId: survey.id, employeeId: { in: employees.map((e) => e.id) } },
    include: { ratings: true },
  });
  // Per-employee rating maps + manager submission status.
  const self = new Map<string, Map<string, number>>();
  const mgr = new Map<string, Map<string, number>>();
  const mgrSubmitted = new Set<string>();
  for (const r of responses) {
    const target = r.raterType === "self" ? self : mgr;
    const m = target.get(r.employeeId) || new Map<string, number>();
    r.ratings.forEach((rt) => m.set(`${rt.itemType}:${rt.itemKey}`, rt.level));
    target.set(r.employeeId, m);
    if (r.raterType === "manager" && r.status === "submitted") mgrSubmitted.add(r.employeeId);
  }

  const cals = await prisma.ratingCalibration.findMany({ where: { organisationId, employeeId: { in: employees.map((e) => e.id) } } });
  const calMap = new Map<string, CalibrationRecord>();
  for (const c of cals) {
    calMap.set(`${c.employeeId}:${c.itemType}:${c.itemKey}`, {
      action: c.action as "calibrate" | "send_back", calibratedLevel: c.calibratedLevel, originalLevel: c.originalLevel,
      reason: c.reason, byName: c.byName, when: when(c.createdAt),
    });
  }

  const instCache = new Map<string, Awaited<ReturnType<typeof getRoleInstrument>>>();
  const rows: CalRow[] = [];
  const awaiting: { name: string; manager: string }[] = [];

  for (const e of employees) {
    if (opts.employeeId && e.id !== opts.employeeId) continue;
    if (!mgrSubmitted.has(e.id)) { awaiting.push({ name: e.fullName, manager: e.manager?.fullName ?? "—" }); continue; }
    if (!e.jobRole) continue;
    const roleKey = e.jobRole.toLowerCase();
    let inst = instCache.get(roleKey);
    if (!inst) { inst = await getRoleInstrument(organisationId, e.jobRole); instCache.set(roleKey, inst); }
    const selfM = self.get(e.id) || new Map();
    const mgrM = mgr.get(e.id) || new Map();
    const managerName = e.manager?.fullName ?? "—";

    const consider = (itemType: "skill" | "competency", itemKey: string, name: string, required: number) => {
      const key = `${itemType}:${itemKey}`;
      const manager = mgrM.get(key);
      if (manager == null) return; // a rating that hasn't been given can't be calibrated
      const s = selfM.get(key) ?? null;
      const ex = calException(s, manager, required, rules);
      const calibration = calMap.get(`${e.id}:${key}`) ?? null;
      if (opts.all || ex.flag || calibration) {
        rows.push({ employeeId: e.id, employeeName: e.fullName, department: e.department ?? "—", role: e.jobRole ?? "—", managerName, itemType, itemKey, name, self: s, manager, required, flag: ex.flag, why: ex.why, delta: s != null ? Math.round((s - manager) * 10) / 10 : null, calibration });
      }
    };
    inst.skills.forEach((sk) => consider("skill", sk.skillId, sk.name, sk.requiredLevel));
    inst.competencies.forEach((c) => consider("competency", c.competencyId, c.name, c.requiredLevel));
  }

  const flagged = rows.filter((r) => r.flag && !r.calibration).length;
  const calibrated = cals.filter((c) => c.action === "calibrate").length;
  const sentBack = cals.filter((c) => c.action === "send_back").length;
  return { rows, employees: employeesList, awaiting, counts: { flagged, calibrated, sentBack, awaiting: awaiting.length } };
}

// --- HR / Programme Admin oversight ("watch the watcher", BRD §6.4b, v2.1) ---------
export type OversightAction = "Calibrated" | "Sent back" | "Undone" | "Send-back cleared" | "Send-back cleared by manager update";
export interface OversightRow { type: OversightAction; employeeName: string; itemName: string; change: string | null; byName: string; when: string; note: string | null; at: number }
export interface CalibrationOversight {
  counts: { calibrations: number; sentBack: number; headsActive: number };
  direction: { net: number; up: number; down: number };
  byHead: { name: string; calibrations: number; sentBack: number; count: number }[];
  activity: OversightRow[];
}

export async function calibrationOversight(organisationId: string): Promise<CalibrationOversight> {
  const cals = await prisma.ratingCalibration.findMany({ where: { organisationId }, orderBy: { createdAt: "desc" } });
  const calibrations = cals.filter((c) => c.action === "calibrate");
  const sent = cals.filter((c) => c.action === "send_back");
  // Net direction = Σ (calibrated − original), with counts raised and lowered.
  const up = calibrations.filter((c) => (c.calibratedLevel ?? c.originalLevel) > c.originalLevel).length;
  const down = calibrations.filter((c) => (c.calibratedLevel ?? c.originalLevel) < c.originalLevel).length;
  const net = Math.round(calibrations.reduce((a, c) => a + ((c.calibratedLevel ?? c.originalLevel) - c.originalLevel), 0) * 10) / 10;
  // Per Department Head: calibrations and send-backs both count as activity.
  const headMap = new Map<string, { calibrations: number; sentBack: number }>();
  cals.forEach((c) => { const h = headMap.get(c.byName) || { calibrations: 0, sentBack: 0 }; if (c.action === "calibrate") h.calibrations++; else h.sentBack++; headMap.set(c.byName, h); });

  const activity: OversightRow[] = cals.map((c) => ({
    type: c.action === "calibrate" ? tx("Calibrated") : tx("Sent back"),
    employeeName: c.employeeName, itemName: c.itemName,
    change: c.action === "calibrate" ? `${c.originalLevel}→${c.calibratedLevel}` : null,
    byName: c.byName, when: when(c.createdAt), note: c.reason, at: c.createdAt.getTime(),
  }));
  // Closed actions (undo, cleared send-backs) live only in the Activity Log — merge them in.
  const logs = await prisma.activityLog.findMany({ where: { category: "Calibration", entityType: "RatingCalibration" }, orderBy: { createdAt: "desc" }, take: 500 });
  for (const l of logs) {
    let after: { kind?: string; employeeName?: string; itemName?: string; level?: number; orgId?: string } = {};
    let before: { level?: number; comment?: string | null; reason?: string | null } = {};
    try { after = l.afterJson ? JSON.parse(l.afterJson) : {}; before = l.beforeJson ? JSON.parse(l.beforeJson) : {}; } catch { continue; }
    if (!after.kind || after.kind === "calibrate" || after.kind === "send_back") continue;
    if (after.orgId && after.orgId !== organisationId) continue; // logs carry the org (single-tenant build otherwise)
    const type: OversightAction = after.kind === "undo" ? tx("Undone") : after.kind === "send_back_cleared" ? tx("Send-back cleared") : tx("Send-back cleared by manager update");
    activity.push({
      type, employeeName: after.employeeName ?? "—", itemName: after.itemName ?? "—",
      change: before.level != null && after.level != null ? `${before.level}→${after.level}` : null,
      byName: l.actorName, when: when(l.createdAt), note: l.reason ?? before.comment ?? before.reason ?? null, at: l.createdAt.getTime(),
    });
  }
  activity.sort((a, b) => b.at - a.at);

  return {
    counts: { calibrations: calibrations.length, sentBack: sent.length, headsActive: headMap.size },
    direction: { net, up, down },
    byHead: [...headMap.entries()].map(([name, h]) => ({ name, ...h, count: h.calibrations + h.sentBack })).sort((a, b) => b.count - a.count),
    activity,
  };
}

// Rating calibration engine (BRD §6.4b, v1.9). Department Heads review the ratings their
// managers submitted and either send them back or record an attributed adjustment. This module
// builds the department calibration queue (exception-based, non-blocking) and the HR oversight
// view. Writes happen in /api/calibration; the gap engine reads calibrations for effective levels.
import "server-only";
import { prisma } from "@/lib/db/prisma";
import { getRoleInstrument } from "@/lib/survey/instrument";
import type { SessionUser } from "@/lib/auth/session";
import { employeeScopeWhere } from "@/lib/auth/scope";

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
  why: string;
  calibration: CalibrationRecord | null;
}

export interface CalibrationQueue {
  rows: CalRow[];
  awaiting: { name: string; manager: string }[];
  counts: { flagged: number; calibrated: number; sentBack: number; awaiting: number };
}

/**
 * Exception test (BRD §6.4b): flag large shortfalls against the required level and wide
 * self-versus-manager disagreements — the items worth a Department Head's review.
 */
export function calException(self: number | null, manager: number, required: number): { flag: boolean; why: string } {
  const d = self != null ? Math.round(Math.abs(self - manager) * 10) / 10 : 0;
  const gap = Math.round((required - manager) * 10) / 10;
  if (gap >= 1.5 && d >= 0.5) return { flag: true, why: `Large shortfall + self/manager disagree (Δ ${d}, gap ${gap})` };
  if (gap >= 1.5) return { flag: true, why: `Rated well below required (gap ${gap})` };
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
  if (!survey) return { rows: [], awaiting: [], counts: { flagged: 0, calibrated: 0, sentBack: 0, awaiting: 0 } };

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
      const ex = calException(s, manager, required);
      const calibration = calMap.get(`${e.id}:${key}`) ?? null;
      if (opts.all || ex.flag || calibration) {
        rows.push({ employeeId: e.id, employeeName: e.fullName, department: e.department, role: e.jobRole, managerName, itemType, itemKey, name, self: s, manager, required, flag: ex.flag, why: ex.why, calibration });
      }
    };
    inst.skills.forEach((sk) => consider("skill", sk.skillId, sk.name, sk.requiredLevel));
    inst.competencies.forEach((c) => consider("competency", c.competencyId, c.name, c.requiredLevel));
  }

  const flagged = rows.filter((r) => r.flag && !r.calibration).length;
  const calibrated = cals.filter((c) => c.action === "calibrate").length;
  const sentBack = cals.filter((c) => c.action === "send_back").length;
  return { rows, awaiting, counts: { flagged, calibrated, sentBack, awaiting: awaiting.length } };
}

// --- HR / Programme Admin oversight ("watch the watcher", BRD §6.4b) ---------
export interface OversightRow { type: "Calibrated" | "Sent back"; employeeName: string; itemName: string; change: string | null; byName: string; when: string; note: string | null }
export interface CalibrationOversight {
  counts: { calibrations: number; sentBack: number; headsActive: number };
  direction: { net: number; up: number; down: number };
  byHead: { name: string; count: number }[];
  activity: OversightRow[];
}

export async function calibrationOversight(organisationId: string): Promise<CalibrationOversight> {
  const cals = await prisma.ratingCalibration.findMany({ where: { organisationId }, orderBy: { createdAt: "desc" } });
  const calibrations = cals.filter((c) => c.action === "calibrate");
  const sent = cals.filter((c) => c.action === "send_back");
  const up = calibrations.filter((c) => (c.calibratedLevel ?? 0) > c.originalLevel).length;
  const down = calibrations.filter((c) => (c.calibratedLevel ?? 0) < c.originalLevel).length;
  const net = Math.round(calibrations.reduce((a, c) => a + ((c.calibratedLevel ?? 0) - c.originalLevel), 0) * 10) / 10;
  const headMap = new Map<string, number>();
  calibrations.forEach((c) => headMap.set(c.byName, (headMap.get(c.byName) ?? 0) + 1));
  const activity: OversightRow[] = cals.map((c) => ({
    type: c.action === "calibrate" ? "Calibrated" : "Sent back",
    employeeName: c.employeeName, itemName: c.itemName,
    change: c.action === "calibrate" ? `${c.originalLevel}→${c.calibratedLevel}` : null,
    byName: c.byName, when: when(c.createdAt), note: c.reason,
  }));
  return {
    counts: { calibrations: calibrations.length, sentBack: sent.length, headsActive: headMap.size },
    direction: { net, up, down },
    byHead: [...headMap.entries()].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count),
    activity,
  };
}

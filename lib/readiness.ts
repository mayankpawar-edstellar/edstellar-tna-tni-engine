// Pipeline readiness (prototype v2.0 "empty until built" + BRD v2.1 §10.3 pipeline stage status).
// Everything downstream of the framework stays blank until Setup → Data Import (2 required sources
// + optional competency framework) → Framework build is complete. Beyond that, each golden-path
// stage (§2.2) is Done / In progress / To do from its artifact state, and a screen whose upstream
// stage has not passed its quality gate renders read-only with a banner naming the blocking stage.
import "server-only";
import { prisma } from "@/lib/db/prisma";
import { getActiveOrg } from "@/lib/org";
import type { StageState } from "@/lib/constants";

export interface Readiness {
  setupDone: boolean;
  employeesDone: boolean;
  jdDone: boolean;
  cfDone: boolean; // competency framework — optional
  importDone: boolean; // all three sources applied (BRD v2.1 §6.1: "N of 3 sources ready")
  frameworkBuilt: boolean;
  frameworkLocked: boolean;
  surveyStatus: string | null; // draft | live | closed
  // v2.1 stage artifacts
  frameworkUnlockReason: string | null; // framework back in Draft after an HR Head unlock
  focusGroups: number;
  themes: number;
  themesConfirmed: number;
  tnaStatus: string | null; // draft | locked
  tnaUnlockReason: string | null;
  tniProgrammes: number;
  tniSent: boolean; // TNI sent to roadmap
  idpItems: number;
  learningPaths: number;
  roadmapStatus: string | null; // draft | constrained | locked
  roadmapUnlockReason: string | null;
  roadmapSentToCalendar: boolean;
  calendarStatus: string | null; // draft | locked
  calendarUnlockReason: string | null;
}

const EMPTY: Readiness = {
  setupDone: false, employeesDone: false, jdDone: false, cfDone: false, importDone: false, frameworkBuilt: false,
  frameworkLocked: false, surveyStatus: null, frameworkUnlockReason: null, focusGroups: 0, themes: 0, themesConfirmed: 0,
  tnaStatus: null, tnaUnlockReason: null, tniProgrammes: 0, tniSent: false, idpItems: 0, learningPaths: 0,
  roadmapStatus: null, roadmapUnlockReason: null, roadmapSentToCalendar: false, calendarStatus: null, calendarUnlockReason: null,
};

export async function getReadiness(): Promise<Readiness> {
  const org = await getActiveOrg();
  if (!org) return EMPTY;
  const id = org.id;
  const [batches, empCount, fv, skillCount, survey, fgCount, themes, tna, tniCount, idpCount, pathCount, roadmap, calendar] = await Promise.all([
    prisma.importBatch.findMany({ where: { organisationId: id }, select: { source: true, status: true } }),
    prisma.employee.count({ where: { organisationId: id } }),
    prisma.frameworkVersion.findFirst({ where: { organisationId: id, current: true }, select: { status: true, unlockReason: true } }),
    prisma.skill.count({ where: { organisationId: id, retired: false } }),
    prisma.survey.findFirst({ where: { organisationId: id }, orderBy: { createdAt: "desc" }, select: { status: true } }),
    prisma.focusGroup.count({ where: { organisationId: id } }),
    prisma.theme.groupBy({ by: ["status"], where: { organisationId: id }, _count: { _all: true } }),
    prisma.tnaReport.findUnique({ where: { organisationId: id }, select: { status: true, unlockReason: true } }),
    prisma.tniProgramme.count({ where: { organisationId: id } }),
    prisma.idpItem.count({ where: { organisationId: id } }),
    prisma.learningPath.count({ where: { organisationId: id } }),
    prisma.roadmapPlan.findUnique({ where: { organisationId: id }, select: { status: true, unlockReason: true, sentToCalendarAt: true } }),
    prisma.calendarPlan.findUnique({ where: { organisationId: id }, select: { status: true, unlockReason: true } }),
  ]);
  const applied = (s: string) => batches.some((b) => b.source === s && b.status === "applied");
  const employeesDone = applied("employeeMaster") || empCount > 0;
  const jdDone = applied("jd");
  const cfDone = applied("competencyFramework");
  const frameworkBuilt = !!fv && skillCount > 0;
  const themeCount = themes.reduce((n, t) => n + t._count._all, 0);
  const draft = (s: { status: string; unlockReason: string | null } | null) => (s && s.status !== "locked" && s.unlockReason ? s.unlockReason : null);
  return {
    setupDone: org.setupComplete,
    employeesDone, jdDone, cfDone,
    importDone: employeesDone && jdDone && cfDone,
    frameworkBuilt,
    frameworkLocked: fv?.status === "locked",
    surveyStatus: survey?.status ?? null,
    frameworkUnlockReason: draft(fv),
    focusGroups: fgCount,
    themes: themeCount,
    themesConfirmed: themes.find((t) => t.status === "confirmed")?._count._all ?? 0,
    tnaStatus: tna?.status ?? null,
    tnaUnlockReason: draft(tna),
    tniProgrammes: tniCount,
    tniSent: !!org.tniSentToRoadmapAt,
    idpItems: idpCount,
    learningPaths: pathCount,
    roadmapStatus: roadmap?.status ?? null,
    roadmapUnlockReason: draft(roadmap),
    roadmapSentToCalendar: !!roadmap?.sentToCalendarAt,
    calendarStatus: calendar?.status ?? null,
    calendarUnlockReason: draft(calendar),
  };
}

/** Views that stay empty until the framework has been built from the client's data. */
export const GATED_VIEWS = new Set([
  "dashboard", "analytics", "gaps", "tna", "survey", "fgd", "tni", "idp", "paths", "roadmap", "calendar", "consolidation",
  "me_survey", "me_gaps", "me_plan", "me_path", "mgr_home", "mgr_assess", "mgr_gaps", "mgr_plans", "mgr_paths",
  "dh_home", "dh_assess", "dh_calibration", "dh_gaps", "dh_plans", "dh_paths", "calibration",
]);

// ---------------------------------------------------------------------------
// Pipeline stage status (BRD v2.1 §10.3) — golden-path order (§2.2).
// ---------------------------------------------------------------------------

export interface StageStatus {
  id: string; // stage id (= menu view id, except the Survey analysis tab)
  label: string;
  state: StageState; // done | now (In progress) | todo
  gate: boolean; // passed its quality gate (downstream screens become editable)
  gateText: string; // what passing the gate means, for the banner
  /** Locked artifact unlocked by the HR Head and back in Draft — "Unlocked — under revision". */
  revision?: string | null;
}

/** Each stage with its upstream dependency (whose gate must pass before this screen is editable). */
const UPSTREAM: Record<string, string | null> = {
  setup: null, import: "setup", framework: "import", survey: "framework", survey_analysis: "survey",
  fgd: "survey_analysis", consolidation: "fgd", gaps: "consolidation", tna: "gaps", tni: "tna",
  // §2.2 stage 13 is "Development Plans + Learning Paths" — both read from the TNI hand-off.
  idp: "tni", paths: "tni", roadmap: "tni", calendar: "roadmap",
};

export function pipelineStages(r: Readiness): StageStatus[] {
  const st = (done: boolean, started: boolean): StageState => (done ? "done" : started ? "now" : "todo");
  const surveyDeployed = r.surveyStatus === "live" || r.surveyStatus === "closed";
  const surveyClosed = r.surveyStatus === "closed";
  const fgdDone = r.themes > 0 && r.themesConfirmed === r.themes;
  const tnaLocked = r.tnaStatus === "locked";
  const roadmapLocked = r.roadmapStatus === "locked";
  const calendarLocked = r.calendarStatus === "locked";
  const importAll = r.importDone;
  const s: StageStatus[] = [
    { id: "setup", label: "Organisation Setup", state: st(r.setupDone, true), gate: r.setupDone, gateText: "setup is complete" },
    { id: "import", label: "Data Import", state: st(importAll, r.setupDone && (r.employeesDone || r.jdDone || r.cfDone)), gate: r.importDone, gateText: "all three sources are applied" },
    { id: "framework", label: "Framework", state: st(r.frameworkLocked, r.frameworkBuilt), gate: r.frameworkLocked, gateText: "the framework is locked", revision: r.frameworkUnlockReason },
    { id: "survey", label: "Survey", state: st(surveyClosed, r.surveyStatus != null), gate: surveyDeployed, gateText: "the survey is deployed" },
    { id: "survey_analysis", label: "Survey analysis", state: st(surveyClosed, surveyDeployed), gate: surveyClosed, gateText: "the survey has closed and its analysis is ready" },
    { id: "fgd", label: "Focus Groups", state: st(fgdDone, r.focusGroups > 0 || r.themes > 0), gate: fgdDone, gateText: "all focus-group themes are confirmed" },
    { id: "consolidation", label: "Consolidation", state: st(fgdDone && surveyClosed, surveyClosed), gate: fgdDone && surveyClosed, gateText: "survey and focus-group signals are reconciled" },
    { id: "gaps", label: "Gap Analysis", state: st(fgdDone && surveyClosed, surveyClosed), gate: fgdDone && surveyClosed, gateText: "gap analysis is final" },
    { id: "tna", label: "TNA Report", state: st(tnaLocked, r.tnaStatus != null), gate: tnaLocked, gateText: "the TNA report is locked", revision: r.tnaUnlockReason },
    { id: "tni", label: "TNI & Programmes", state: st(r.tniSent, r.tniProgrammes > 0), gate: r.tniSent, gateText: "the TNI is sent to the roadmap" },
    { id: "idp", label: "Development Plans", state: st(r.tniSent && r.idpItems > 0, r.idpItems > 0 || tnaLocked), gate: true, gateText: "" },
    { id: "paths", label: "Learning Paths", state: st(r.tniSent && r.learningPaths > 0, r.learningPaths > 0), gate: true, gateText: "" },
    { id: "roadmap", label: "Roadmap", state: st(roadmapLocked, r.roadmapStatus != null), gate: roadmapLocked, gateText: "the roadmap is locked", revision: r.roadmapUnlockReason },
    { id: "calendar", label: "Training Calendar", state: st(calendarLocked, r.calendarStatus != null), gate: calendarLocked, gateText: "the calendar is locked", revision: r.calendarUnlockReason },
  ];
  return s;
}

export interface ViewGate {
  /** Upstream stage that hasn't passed its quality gate → the screen is read-only. */
  blockedBy: StageStatus | null;
  /** Nearest upstream locked artifact currently unlocked for revision. */
  revision: StageStatus | null;
}

/** Map a portal view onto its pipeline stage (admin pipeline screens only). */
const VIEW_STAGE: Record<string, string> = {
  survey: "survey", fgd: "fgd", consolidation: "consolidation", gaps: "gaps", tna: "tna", tni: "tni",
  idp: "idp", paths: "paths", roadmap: "roadmap", calendar: "calendar",
};

/**
 * Read-only / revision state for a screen. Framework and Data Import keep their hard locks
 * (LockedView / ImportView), so only screens from the Survey onward are evaluated here.
 */
export function viewGate(view: string, stages: StageStatus[]): ViewGate {
  const stageId = VIEW_STAGE[view];
  if (!stageId) return { blockedBy: null, revision: null };
  const byId = new Map(stages.map((s) => [s.id, s]));
  // Walk upstream: the first stage (nearest the start of the path) that hasn't passed blocks.
  const chain: StageStatus[] = [];
  let up = UPSTREAM[stageId];
  while (up) { const s = byId.get(up); if (s) chain.unshift(s); up = UPSTREAM[up]; }
  const blockedBy = chain.find((s) => !s.gate) ?? null;
  const revision = [...chain].reverse().find((s) => s.revision) ?? null;
  return { blockedBy, revision };
}

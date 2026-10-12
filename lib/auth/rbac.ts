// RBAC permission matrix — BRD §11.3, encoded verbatim.
// Codes: F full · A approve · E edit/contribute · V view · then a scope suffix
//   O own only · T team only · D department only. "-" = no access.
// `can()` decides which ACTIONS a role may perform; row-level record scope is a separate
// concern handled in lib/auth/scope.ts (a Manager may `view gaps` (RBAC) but only for their
// own reports (scope) — both are enforced at the data layer, BRD §11).

import type { Role } from "@/lib/constants";

export type PermLevel = "F" | "A" | "E" | "V" | null;
export type PermScope = "O" | "T" | "D" | null;
export interface Perm {
  level: PermLevel;
  scope: PermScope;
}

// The set of actions in the matrix (stable ids used across the app).
export const ACTIONS = [
  "org.setup",
  "data.import",
  "framework.import",
  "framework.build",
  "framework.authoring",
  "framework.edit",
  "framework.lock",
  "survey.configure",
  "survey.lock",
  "survey.self",
  "survey.manager",
  "rating.calibrate",
  "calibration.oversight",
  "surveyAnalysis.view",
  "fgd.manage",
  "skillsMatrix.view",
  "gaps.view",
  "tna.run",
  "tna.approve",
  "tni.generate",
  "idp.edit",
  "paths.edit",
  "roadmap.create",
  "budget.edit",
  "calendar.modify",
  "calendar.lock",
  "services.request",
  "reports.view",
  "notify.configure",
  "users.manage",
  "activity.view",
  "ai.configure",
] as const;
export type Action = (typeof ACTIONS)[number];

// Raw codes straight from the §11.3 table. Column order: PA, HR, DH, MGR, EMP, FAC.
const COLS: Role[] = ["PROGRAM_ADMIN", "HR_HEAD", "DEPT_HEAD", "MANAGER", "EMPLOYEE", "FACILITATOR"];
const MATRIX: Record<Action, [string, string, string, string, string, string]> = {
  "org.setup":            ["F", "V", "-", "-", "-", "-"],
  "data.import":          ["F", "V", "-", "-", "-", "-"],
  "framework.import":     ["F", "V", "-", "-", "-", "-"],
  "framework.build":      ["F", "-", "-", "-", "-", "-"],
  "framework.authoring":  ["F", "E", "-", "-", "-", "-"],
  "framework.edit":       ["E", "A", "A/D", "-", "-", "-"],
  "framework.lock":       ["E", "A", "-", "-", "-", "-"],
  "survey.configure":     ["F", "E", "-", "-", "-", "-"],
  // Survey instrument validation (prototype v2.0): the HR Head validates & locks the generated
  // questionnaires; the Programme Admin can only deploy once locked (separation of duties).
  "survey.lock":          ["E", "A", "-", "-", "-", "-"],
  "survey.self":          ["-", "-", "-", "-", "E/O", "-"],
  "survey.manager":       ["-", "-", "E/D", "E/T", "-", "-"],
  // Rating calibration (BRD §6.4b, v1.9): Department Head only, within their department.
  // The calibrate action is deliberately withheld from HR and Programme Admin so the
  // calibrator and the overseer stay separate.
  "rating.calibrate":     ["-", "-", "E/D", "-", "-", "-"],
  // Read-only calibration oversight ("watch the watcher") — HR and Programme Admin.
  "calibration.oversight":["V", "V", "-", "-", "-", "-"],
  "surveyAnalysis.view":  ["V", "V", "V/D", "V/T", "-", "-"],
  "fgd.manage":           ["V", "V", "-", "-", "-", "F"],
  "skillsMatrix.view":    ["V", "V", "V/D", "V/T", "V/O", "-"],
  "gaps.view":            ["V", "V", "V/D", "V/T", "V/O", "-"],
  "tna.run":              ["F", "A", "-", "-", "-", "-"],
  "tna.approve":          ["E", "A", "A/D", "-", "-", "-"],
  "tni.generate":         ["F", "A", "-", "-", "-", "-"],
  "idp.edit":             ["V", "V", "V/D", "E/T", "V/O", "-"],
  "paths.edit":           ["V", "V", "V/D", "E/T", "V/O", "-"],
  "roadmap.create":       ["F", "A", "-", "-", "-", "-"],
  "budget.edit":          ["E", "A", "-", "-", "-", "-"],
  "calendar.modify":      ["F", "A", "E/D", "V/T", "V/O", "-"],
  "calendar.lock":        ["E", "A", "-", "-", "-", "-"],
  "services.request":     ["F", "F", "-", "-", "-", "-"],
  "reports.view":         ["F", "F", "V/D", "V/T", "V/O", "-"],
  "notify.configure":     ["F", "E", "-", "-", "-", "-"],
  "users.manage":         ["F", "-", "-", "-", "-", "-"],
  "activity.view":        ["V", "V", "-", "-", "-", "-"],
  // AI governance (BRD §10.4, v2.0): deployment mode + per-step control.
  "ai.configure":         ["F", "V", "-", "-", "-", "-"],
};

function parseCode(code: string): Perm {
  if (!code || code === "-") return { level: null, scope: null };
  const [lvl, sc] = code.split("/");
  return { level: (lvl as PermLevel) ?? null, scope: (sc as PermScope) ?? null };
}

/** The permission cell for a role+action (level + record scope). */
export function permission(role: Role, action: Action): Perm {
  const row = MATRIX[action];
  const idx = COLS.indexOf(role);
  if (!row || idx < 0) return { level: null, scope: null };
  return parseCode(row[idx]);
}

const RANK: Record<Exclude<PermLevel, null>, number> = { V: 1, E: 2, A: 3, F: 4 };

/**
 * Does `role` have at least `need` on `action`?
 * @param need minimum level required — "V" view, "E" edit, "A" approve, "F" full. Default "V".
 */
export function can(role: Role, action: Action, need: Exclude<PermLevel, null> = "V"): boolean {
  const p = permission(role, action);
  if (!p.level) return false;
  return RANK[p.level] >= RANK[need];
}

/** Convenience: can this role approve/lock this artifact? */
export function canApprove(role: Role, action: Action): boolean {
  return can(role, action, "A");
}

// Human-readable labels for the permission-matrix display (Users & Access).
export const ACTION_LABELS: Record<Action, string> = {
  "org.setup": "Organisation setup", "data.import": "Data import & sanitisation", "framework.import": "JD & framework import",
  "framework.build": "Trigger framework build", "framework.authoring": "Framework authoring & taxonomy", "framework.edit": "Framework edit & validate",
  "framework.lock": "Framework lock & publish", "survey.configure": "Configure survey", "survey.lock": "Validate & lock survey instrument", "survey.self": "Complete self-assessment",
  "survey.manager": "Complete manager ratings", "rating.calibrate": "Calibrate manager ratings", "calibration.oversight": "Calibration oversight (view)",
  "surveyAnalysis.view": "Survey analysis (view)", "fgd.manage": "Focus group setup & notes",
  "skillsMatrix.view": "View Skills Matrix", "gaps.view": "View gap analysis", "tna.run": "Run & generate TNA", "tna.approve": "Approve TNA report",
  "tni.generate": "Generate TNI / non-training", "idp.edit": "View & edit IDPs", "paths.edit": "View & edit learning paths",
  "roadmap.create": "Roadmap create & sequence", "budget.edit": "Budgeting", "calendar.modify": "Calendar draft, modify & status",
  "calendar.lock": "Calendar approve & lock", "services.request": "Edstellar Services request", "reports.view": "View & export reports",
  "notify.configure": "Configure notifications", "users.manage": "User management", "activity.view": "Activity log / audit", "ai.configure": "AI deployment & per-step control",
};

/** The raw §11.3 code for a role+action (for the matrix display). */
export function permissionCode(role: Role, action: Action): string {
  const idx = COLS.indexOf(role);
  const row = MATRIX[action];
  return row && idx >= 0 ? row[idx] : "-";
}

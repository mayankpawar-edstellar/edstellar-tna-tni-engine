// RBAC permission matrix — BRD §11.3, encoded verbatim.
// Codes: F full · A approve · E edit/contribute · V view · then a scope suffix
//   O own only · T team only · D department only. "-" = no access.
// `can()` decides which ACTIONS a role may perform; row-level record scope is a separate
// concern handled in lib/auth/scope.ts (a Manager may `view gaps` (RBAC) but only for their
// own reports (scope) — both are enforced at the data layer, BRD §11).

import type { Role } from "@/lib/constants";
import { tx } from "@/lib/i18n/config";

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
  "dashboard.view",
  "analytics.view",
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
  // Programme Admin may also run focus-group setup (participants, groups, assignment).
  "fgd.manage":           ["F", "V", "-", "-", "-", "F"],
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
  // v2.1 rows: cycle dashboard and illustrative analytics are PA/HR views.
  "dashboard.view":       ["V", "V", "-", "-", "-", "-"],
  "analytics.view":       ["V", "V", "-", "-", "-", "-"],
};

function parseCode(code: string): Perm {
  if (!code || code === "-") return { level: null, scope: null };
  const [lvl, sc] = code.split("/");
  return { level: (lvl as PermLevel) ?? null, scope: (sc as PermScope) ?? null };
}

// --- Permission overrides (BRD §11.6 permission screen, v2.1) -----------------
// The Programme Admin may tighten a cell (active immediately); widening beyond the §11.3 default
// is stored as "pending" until the HR Head approves it. Only ACTIVE overrides are enforced.
// `can()`/`permission()` stay synchronous: the active overrides live in an in-memory cache that
// lib/auth/overrides.ts (server-only) loads from the database on first use per process, refreshes
// after every override change, and re-checks on a short TTL (so multi-process deploys converge).
// The cache sits on globalThis so every route/RSC bundle in the process sees the same map.
// Multi-tenant: one cache per organisation, keyed by the tenant id the server registers through
// `__tenantKeySync` (lib/db/prisma.ts). Client bundles have no hook and see the §11.3 defaults.
const overrideStore = globalThis as unknown as {
  __permOverridesByTenant?: Map<string, { m: Map<string, string>; at: number }>;
  __tenantKeySync?: () => string | undefined;
};
function tenantKey(): string {
  try { return overrideStore.__tenantKeySync?.() ?? "_"; } catch { return "_"; }
}
function tenantOverrides(key = tenantKey()) {
  return (overrideStore.__permOverridesByTenant ??= new Map()).get(key);
}

/** Replace the active-override cache for the current tenant (called by the server-side loader). Key: `${action}|${role}`. */
export function setPermissionOverrides(rows: { action: string; role: string; code: string }[], key = tenantKey()) {
  const m = new Map<string, string>();
  for (const r of rows) {
    if (!(ACTIONS as readonly string[]).includes(r.action) || !COLS.includes(r.role as Role)) continue;
    if (isLockedCell(r.action as Action, r.role as Role)) continue; // separation-of-duty cells never change
    m.set(`${r.action}|${r.role}`, r.code);
  }
  (overrideStore.__permOverridesByTenant ??= new Map()).set(key, { m, at: Date.now() });
}

/** When the current tenant's cache was last loaded (ms epoch) — 0 if never. */
export function permissionOverridesLoadedAt(key = tenantKey()): number {
  return tenantOverrides(key)?.at ?? 0;
}

/** Organisation super admin / admin: full access to every action, no approval separation. */
export const FULL_ACCESS_ROLES: readonly Role[] = ["SUPER_ADMIN", "ADMIN"];
export function isFullAccess(role: Role): boolean {
  return FULL_ACCESS_ROLES.includes(role);
}
/** HR-Head-only approvals/locks: the HR Head, or an organisation super admin / admin. */
export function isHrAuthority(role: Role): boolean {
  return role === "HR_HEAD" || isFullAccess(role);
}

/** The §11.3 DEFAULT code for a role+action (ignores overrides). */
export function permissionCode(role: Role, action: Action): string {
  if (isFullAccess(role)) return MATRIX[action] ? "F" : "-";
  const idx = COLS.indexOf(role);
  const row = MATRIX[action];
  return row && idx >= 0 ? row[idx] : "-";
}

/** The EFFECTIVE code for a role+action: an active override where one exists, else the §11.3 default. */
export function effectiveCode(role: Role, action: Action): string {
  if (isFullAccess(role)) return permissionCode(role, action);
  return tenantOverrides()?.m.get(`${action}|${role}`) ?? permissionCode(role, action);
}

/** The permission cell for a role+action (level + record scope), honouring active overrides. */
export function permission(role: Role, action: Action): Perm {
  if (isFullAccess(role)) return MATRIX[action] ? { level: "F", scope: null } : { level: null, scope: null };
  if (!MATRIX[action] || COLS.indexOf(role) < 0) return { level: null, scope: null };
  return parseCode(effectiveCode(role, action));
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
  "org.setup": tx("Organisation setup"), "data.import": tx("Data import & sanitisation"), "framework.import": tx("JD & framework import"),
  "framework.build": tx("Trigger framework build"), "framework.authoring": tx("Framework authoring & taxonomy"), "framework.edit": tx("Framework edit & validate"),
  "framework.lock": tx("Framework lock & publish"), "survey.configure": tx("Configure survey"), "survey.lock": tx("Validate & lock survey instrument"), "survey.self": tx("Complete self-assessment"),
  "survey.manager": tx("Complete manager ratings"), "rating.calibrate": tx("Calibrate / send back manager ratings"), "calibration.oversight": tx("Calibration oversight (view)"),
  "surveyAnalysis.view": tx("Survey analysis (view)"), "fgd.manage": tx("Focus group setup & notes"),
  "skillsMatrix.view": tx("View Skills Matrix"), "gaps.view": tx("View gap analysis"), "tna.run": tx("Run & generate TNA"), "tna.approve": tx("Approve TNA report"),
  "tni.generate": tx("Generate TNI / non-training"), "idp.edit": tx("View & edit IDPs"), "paths.edit": tx("View & edit learning paths"),
  "roadmap.create": tx("Roadmap create & sequence"), "budget.edit": tx("Budgeting"), "calendar.modify": tx("Calendar draft, modify & status"),
  "calendar.lock": tx("Calendar approve & lock"), "services.request": tx("Edstellar Services request"), "reports.view": tx("View & export reports"),
  "notify.configure": tx("Configure notifications"), "users.manage": tx("User management"), "activity.view": tx("Activity log / audit"), "ai.configure": tx("AI deployment and step settings"),
  "dashboard.view": tx("Cycle dashboard (view)"), "analytics.view": tx("Analytics (illustrative, view)"),
};

// --- Separation of duties (cannot be overridden) ---------------------------------
// Whole rows that encode a separation rule: calibrator ≠ overseer, and the HR-only locks.
const LOCKED_ROWS: Partial<Record<Action, string>> = {
  "rating.calibrate": tx("Calibrator ≠ overseer — calibration stays with the Department Head"),
  "calibration.oversight": tx("Calibrator ≠ overseer — oversight stays with HR and the Programme Admin"),
  "framework.lock": tx("HR-only lock — no prepare-and-approve on the same artifact"),
  "survey.lock": tx("HR-only lock — no prepare-and-approve on the same artifact"),
  "tna.approve": tx("HR-only approval — no prepare-and-approve on the same artifact"),
  "calendar.lock": tx("HR-only lock — no prepare-and-approve on the same artifact"),
  "users.manage": tx("Lock-out protection — user management cannot be removed from the Programme Admin or granted elsewhere"),
};

/** Why a cell is locked (separation of duties), or null when it may be edited. */
export function lockedReason(action: Action, role: Role): string | null {
  if (isFullAccess(role)) return tx("Super Admin and Admin always hold full access");
  if (LOCKED_ROWS[action]) return LOCKED_ROWS[action]!;
  // Any default approve cell (roadmap / budget / TNA run / TNI / framework edit approvals) is an
  // approval in a prepare-and-approve pair, so it cannot be tightened away or re-assigned.
  if (permissionCode(role, action).startsWith("A")) return tx("Approval cell — no prepare-and-approve on the same artifact");
  return null;
}
export function isLockedCell(action: Action, role: Role): boolean {
  return lockedReason(action, role) !== null;
}

/** Scope suffix a widened cell takes when its default is "-" (the role's natural record scope). */
const ROLE_SUFFIX: Record<Role, PermScope> = { SUPER_ADMIN: null, ADMIN: null, PROGRAM_ADMIN: null, HR_HEAD: null, DEPT_HEAD: "D", MANAGER: "T", EMPLOYEE: "O", FACILITATOR: null };

/** Rank of a code's level (0 = no access). */
export function codeRank(code: string): number {
  const lvl = parseCode(code).level;
  return lvl ? RANK[lvl] : 0;
}

/**
 * Normalise a requested level for a cell, preserving the scope suffix (/D, /T, /O) of the §11.3
 * default (or the role's natural scope when the default is "-"). Returns null for an invalid level.
 */
export function normaliseCode(action: Action, role: Role, level: string): string | null {
  if (level === "-" || level === "") return "-";
  const lvl = level.split("/")[0] as PermLevel;
  if (!lvl || !(lvl in RANK)) return null;
  const def = parseCode(permissionCode(role, action));
  const scope = def.level ? def.scope : ROLE_SUFFIX[role];
  return scope ? `${lvl}/${scope}` : lvl;
}

// --- Roles & scope (generated from the matrix so it cannot diverge) ---------------
const SCOPE_TEXT: Record<string, string> = {
  org: tx("Organisation-wide: every department, team and employee record."),
  department: tx("Their own department only: every team and employee in it, nobody outside it."),
  team: tx("Their direct reports only, plus their own record."),
  own: tx("Their own record only."),
  sessions: tx("Focus-group sessions they facilitate; no individual employee or survey records."),
};
const LEVEL_TEXT: Record<Exclude<PermLevel, null>, string> = { F: tx("Full"), A: tx("Approve"), E: tx("Edit / contribute"), V: tx("View") };
const SUFFIX_TEXT: Record<Exclude<PermScope, null>, string> = { O: tx("own record"), T: tx("own team"), D: tx("own department") };

export interface RoleSummary {
  role: Role;
  scopeText: string;
  /** Matrix rows the role can reach, grouped by level, each with the scope note. */
  groups: { level: string; items: { action: Action; label: string; code: string; scope: string | null }[] }[];
}

/** Plain-language summary of one role, built from the EFFECTIVE matrix. */
export function roleSummary(role: Role, scopeKind: string): RoleSummary {
  const groups: RoleSummary["groups"] = [];
  for (const lvl of ["F", "A", "E", "V"] as const) {
    const items = (ACTIONS as readonly Action[])
      .map((a) => ({ a, code: effectiveCode(role, a) }))
      .filter((x) => parseCode(x.code).level === lvl)
      .map((x) => { const sc = parseCode(x.code).scope; return { action: x.a, label: ACTION_LABELS[x.a], code: x.code, scope: sc ? SUFFIX_TEXT[sc] : null }; });
    if (items.length) groups.push({ level: LEVEL_TEXT[lvl], items });
  }
  return { role, scopeText: SCOPE_TEXT[scopeKind] ?? scopeKind, groups };
}

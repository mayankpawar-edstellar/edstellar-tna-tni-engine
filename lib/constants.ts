// Shared constants — roles, portals, currencies, criticality, proficiency scale, nav.
// SQLite has no enums, so these string unions are the single source of truth, validated
// with zod at API boundaries.
import { can, isFullAccess, type Action } from "@/lib/auth/rbac";

// --- Roles (BRD §3 / §11.1) ---
export const ROLE_LIST = [
  "SUPER_ADMIN",
  "ADMIN",
  "PROGRAM_ADMIN",
  "HR_HEAD",
  "DEPT_HEAD",
  "MANAGER",
  "EMPLOYEE",
  "FACILITATOR",
] as const;
export type Role = (typeof ROLE_LIST)[number];

export type Portal = "admin" | "department" | "manager" | "employee";
export type ScopeKind = "org" | "department" | "team" | "own" | "sessions";

export const ROLE_META: Record<Role, { label: string; portal: Portal; scope: ScopeKind; short: string }> = {
  // Organisation owners (onboarding): full access to every module, no HR-only approval gates.
  SUPER_ADMIN: { label: "Super Admin", portal: "admin", scope: "org", short: "Super Admin" },
  ADMIN: { label: "Admin", portal: "admin", scope: "org", short: "Admin" },
  PROGRAM_ADMIN: { label: "Programme Admin", portal: "admin", scope: "org", short: "Admin" },
  HR_HEAD: { label: "HR Head", portal: "admin", scope: "org", short: "HR Head" },
  // Department Head is a first-class login (BRD §3, v1.9): department-wide, manager-style
  // access plus calibration authority over the managers' ratings.
  DEPT_HEAD: { label: "Department Head", portal: "department", scope: "department", short: "Dept Head" },
  MANAGER: { label: "Manager", portal: "manager", scope: "team", short: "Manager" },
  EMPLOYEE: { label: "Employee", portal: "employee", scope: "own", short: "Employee" },
  FACILITATOR: { label: "Focus Group Facilitator", portal: "admin", scope: "sessions", short: "Facilitator" },
};

export function isRole(v: unknown): v is Role {
  return typeof v === "string" && (ROLE_LIST as readonly string[]).includes(v);
}

// --- Currencies (BRD §6.11) ---
export const CURRENCIES: Record<string, { symbol: string; locale: string; label: string }> = {
  INR: { symbol: "₹", locale: "en-IN", label: "INR (₹)" },
  USD: { symbol: "$", locale: "en-US", label: "USD ($)" },
  EUR: { symbol: "€", locale: "en-IE", label: "EUR (€)" },
  GBP: { symbol: "£", locale: "en-GB", label: "GBP (£)" },
  AED: { symbol: "AED ", locale: "en-US", label: "AED (د.إ)" },
};

// --- Criticality (BRD §2.4). C1 most critical → highest weight. ---
export const CRITICALITY = ["C1", "C2", "C3", "C4"] as const;
export type Criticality = (typeof CRITICALITY)[number];
export const CRIT_WEIGHT: Record<Criticality, number> = { C1: 4, C2: 3, C3: 2, C4: 1 };

// --- Proficiency scale (BRD §6.4a, v1.9) ---
// Four framework levels, with a half-step between each → a seven-point scale
// (1, 1.5, 2, 2.5, 3, 3.5, 4). Half-steps apply to skills and to the rolled-up competency
// proficiency level; competency behavioural statements and required levels stay whole numbers.
// A single rating is always whole or half; any other fraction is the result of averaging.
export const PROFICIENCY_SCALE: { level: number; name: string; descriptor: string }[] = [
  { level: 1, name: "Awareness", descriptor: "Aware of the concept; needs guidance" },
  { level: 2, name: "Working", descriptor: "Applies with support in routine cases" },
  { level: 3, name: "Practitioner", descriptor: "Works independently across most cases" },
  { level: 4, name: "Expert", descriptor: "Leads and coaches others; handles novel cases" },
];
export const LEVEL_NAME = ["", "Awareness", "Working", "Practitioner", "Expert"];
export const MAX_LEVEL = 4;

// The seven-point half-step scale for the rating controls. [value, label, hint].
export const PROF7: { value: number; name: string; hint: string }[] = [
  { value: 1, name: "Awareness", hint: "" },
  { value: 1.5, name: "1.5", hint: "Between Awareness and Working" },
  { value: 2, name: "Working", hint: "" },
  { value: 2.5, name: "2.5", hint: "Between Working and Practitioner" },
  { value: 3, name: "Practitioner", hint: "" },
  { value: 3.5, name: "3.5", hint: "Between Practitioner and Expert" },
  { value: 4, name: "Expert", hint: "" },
];

/** Snap a value to the nearest half-step (a legitimate individual rating). */
export function snapHalf(x: number): number {
  return Math.round(x * 2) / 2;
}

/** Name for a (possibly half-step) level. Half-steps read as "<lower>+" (e.g. 2.5 → "Working+"). */
export function levelLabel(n: number | null | undefined): string {
  if (n == null) return "—";
  if (Math.abs((n % 1) - 0.5) < 1e-9) return (LEVEL_NAME[Math.floor(n)] || LEVEL_NAME[1]) + "+";
  return LEVEL_NAME[Math.round(n)] || LEVEL_NAME[1];
}

// --- Activity-log areas (BRD §10.3 fixed list) — defined in lib/rules.ts ---
export { ACTIVITY_AREAS as ACTIVITY_CATEGORIES } from "@/lib/rules";

// --- Navigation (ported from prototype NAV / MGR_NAV / EMP_NAV; BRD v2.1 §11 portals & menus) ---
export type StageState = "done" | "now" | "todo";
export const STAGE_TEXT: Record<StageState, string> = { done: "Done", now: "In progress", todo: "To do" };
export type NavItem = { id: string; label: string; icon: string; stage?: StageState; stageNote?: string };
export type NavGroup = { grp: string; items: NavItem[] };

// Admin portal (Programme Admin, HR Head, Facilitator) — grouped Overview, Setup, Assessment,
// Analysis, Planning, Edstellar, Settings. Each role sees only the items its RBAC row allows
// (navForRole); the Facilitator effectively sees Focus Groups only.
export const ADMIN_NAV: NavGroup[] = [
  { grp: "Overview", items: [
    { id: "getting_started", label: "Getting started", icon: "check" },
    { id: "dashboard", label: "Dashboard", icon: "dashboard" },
    { id: "analytics", label: "Analytics", icon: "target" },
  ]},
  { grp: "Setup", items: [
    { id: "setup", label: "Organisation Setup", icon: "building" },
    { id: "import", label: "Data Import", icon: "upload" },
    { id: "framework", label: "Framework", icon: "layers" },
  ]},
  { grp: "Assessment", items: [
    { id: "survey", label: "Survey", icon: "clipboard" },
    { id: "fgd", label: "Focus Groups", icon: "messages" },
  ]},
  { grp: "Analysis", items: [
    { id: "consolidation", label: "Consolidation", icon: "list" },
    { id: "gaps", label: "Gap Analysis", icon: "target" },
    { id: "tna", label: "TNA Report", icon: "file" },
    { id: "tni", label: "TNI & Programmes", icon: "list" },
  ]},
  { grp: "Planning", items: [
    { id: "idp", label: "Development Plans", icon: "users" },
    { id: "paths", label: "Learning Paths", icon: "grad" },
    { id: "roadmap", label: "Roadmap", icon: "route" },
    { id: "calendar", label: "Training Calendar", icon: "calendar" },
  ]},
  { grp: "Edstellar", items: [
    { id: "services", label: "Edstellar Services", icon: "layers" },
  ]},
  { grp: "Settings", items: [
    { id: "calibration", label: "Rating Calibration", icon: "target" },
    { id: "ai", label: "AI & Deployment", icon: "cpu" },
    { id: "access", label: "Users & Access", icon: "users" },
    { id: "activity", label: "Activity Log", icon: "list" },
  ]},
];

/** RBAC row (minimum view) that gates each admin menu item (BRD §11.3). */
export const ADMIN_NAV_PERM: Record<string, Action> = {
  dashboard: "dashboard.view",
  analytics: "analytics.view",
  setup: "org.setup",
  import: "data.import",
  framework: "framework.lock",
  survey: "survey.configure",
  fgd: "fgd.manage",
  consolidation: "gaps.view",
  gaps: "gaps.view",
  tna: "tna.run",
  tni: "tni.generate",
  idp: "idp.edit",
  paths: "paths.edit",
  roadmap: "roadmap.create",
  calendar: "calendar.lock",
  services: "services.request",
  calibration: "calibration.oversight",
  ai: "ai.configure",
  access: "users.manage",
  activity: "activity.view",
};

// Manager portal — opens on Team overview.
export const MANAGER_NAV: NavGroup[] = [
  { grp: "My team", items: [
    { id: "mgr_home", label: "Team overview", icon: "dashboard" },
    { id: "mgr_assess", label: "Team assessments", icon: "clipboard" },
    { id: "mgr_gaps", label: "Team gaps", icon: "target" },
    { id: "mgr_plans", label: "Team plans", icon: "users" },
    { id: "mgr_paths", label: "Team learning paths", icon: "grad" },
  ]},
];

// Department Head portal (BRD v2.1 §11) — opens on Department overview; adds Rating calibration,
// with Department gaps, plans and learning paths. "dh_assess" is no longer a menu item but its
// route stays reachable (PORTAL_EXTRA_VIEWS) for in-screen links.
export const DEPARTMENT_NAV: NavGroup[] = [
  { grp: "My department", items: [
    { id: "dh_home", label: "Department overview", icon: "dashboard" },
    { id: "dh_calibration", label: "Rating calibration", icon: "target" },
    { id: "dh_gaps", label: "Department gaps", icon: "target" },
    { id: "dh_plans", label: "Department plans", icon: "users" },
    { id: "dh_paths", label: "Department learning paths", icon: "grad" },
  ]},
];

// Employee portal — opens on My assessment.
export const EMPLOYEE_NAV: NavGroup[] = [
  { grp: "My development", items: [
    { id: "me_survey", label: "My assessment", icon: "clipboard" },
    { id: "me_gaps", label: "My skills & gaps", icon: "target" },
    { id: "me_plan", label: "My development plan", icon: "users" },
    { id: "me_path", label: "My learning path", icon: "grad" },
  ]},
];

/** Routes a portal may open that are not menu items (reached from in-screen links only). */
export const PORTAL_EXTRA_VIEWS: Record<Portal, string[]> = {
  admin: [], manager: [], employee: [], department: ["dh_assess"],
};

export function navForPortal(portal: Portal): NavGroup[] {
  if (portal === "employee") return EMPLOYEE_NAV;
  if (portal === "manager") return MANAGER_NAV;
  if (portal === "department") return DEPARTMENT_NAV;
  return ADMIN_NAV;
}

/** The menu a role actually sees: its portal menu, with admin items filtered by RBAC row. */
export function navForRole(role: Role): NavGroup[] {
  const portal = ROLE_META[role].portal;
  const nav = navForPortal(portal);
  if (portal !== "admin") return nav;
  return nav
    .map((g) => ({ ...g, items: g.items.filter((i) => {
      if (i.id === "getting_started") return isFullAccess(role); // organisation owners only
      const a = ADMIN_NAV_PERM[i.id]; return !a || can(role, a, "V");
    }) }))
    .filter((g) => g.items.length > 0);
}

/** Every view id a role may open (menu items + non-menu extras). */
export function viewsForRole(role: Role): Set<string> {
  const ids = navForRole(role).flatMap((g) => g.items.map((i) => i.id));
  return new Set([...ids, ...PORTAL_EXTRA_VIEWS[ROLE_META[role].portal]]);
}

/** Landing screen. Pass the role to land on the first screen the role can actually open. */
export function homeForPortal(portal: Portal, role?: Role): string {
  if (portal === "employee") return "me_survey";
  if (portal === "manager") return "mgr_home";
  if (portal === "department") return "dh_home";
  if (role) {
    // e.g. the Facilitator has no dashboard row → lands on Focus Groups.
    const nav = navForRole(role);
    if (!nav.some((g) => g.items.some((i) => i.id === "dashboard"))) return nav[0]?.items[0]?.id ?? "dashboard";
  }
  return "dashboard";
}

export function homeForRole(role: Role): string {
  return homeForPortal(ROLE_META[role].portal, role);
}

// Flat label lookup for breadcrumbs.
export const NAV_LABELS: Record<string, string> = {
  ...Object.fromEntries(
    [...ADMIN_NAV, ...MANAGER_NAV, ...DEPARTMENT_NAV, ...EMPLOYEE_NAV].flatMap((g) => g.items.map((i) => [i.id, i.label]))
  ),
  dh_assess: "Team assessments",
};

// Shared constants — roles, portals, currencies, criticality, proficiency scale, nav.
// SQLite has no enums, so these string unions are the single source of truth, validated
// with zod at API boundaries.
import { can, isFullAccess, type Action } from "@/lib/auth/rbac";
import { tx } from "@/lib/i18n/config";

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
  SUPER_ADMIN: { label: tx("Super Admin"), portal: "admin", scope: "org", short: tx("Super Admin") },
  ADMIN: { label: tx("Admin"), portal: "admin", scope: "org", short: tx("Admin") },
  PROGRAM_ADMIN: { label: tx("Programme Admin"), portal: "admin", scope: "org", short: tx("Admin") },
  HR_HEAD: { label: tx("HR Head"), portal: "admin", scope: "org", short: tx("HR Head") },
  // Department Head is a first-class login (BRD §3, v1.9): department-wide, manager-style
  // access plus calibration authority over the managers' ratings.
  DEPT_HEAD: { label: tx("Department Head"), portal: "department", scope: "department", short: tx("Dept Head") },
  MANAGER: { label: tx("Manager"), portal: "manager", scope: "team", short: tx("Manager") },
  EMPLOYEE: { label: tx("Employee"), portal: "employee", scope: "own", short: tx("Employee") },
  FACILITATOR: { label: tx("Focus Group Facilitator"), portal: "admin", scope: "sessions", short: tx("Facilitator") },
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
  { level: 1, name: tx("Awareness"), descriptor: tx("Aware of the concept; needs guidance") },
  { level: 2, name: tx("Working"), descriptor: tx("Applies with support in routine cases") },
  { level: 3, name: tx("Practitioner"), descriptor: tx("Works independently across most cases") },
  { level: 4, name: tx("Expert"), descriptor: tx("Leads and coaches others; handles novel cases") },
];
export const LEVEL_NAME = ["", tx("Awareness"), tx("Working"), tx("Practitioner"), tx("Expert")];
export const MAX_LEVEL = 4;

// The seven-point half-step scale for the rating controls. [value, label, hint].
export const PROF7: { value: number; name: string; hint: string }[] = [
  { value: 1, name: tx("Awareness"), hint: "" },
  { value: 1.5, name: "1.5", hint: tx("Between Awareness and Working") },
  { value: 2, name: tx("Working"), hint: "" },
  { value: 2.5, name: "2.5", hint: tx("Between Working and Practitioner") },
  { value: 3, name: tx("Practitioner"), hint: "" },
  { value: 3.5, name: "3.5", hint: tx("Between Practitioner and Expert") },
  { value: 4, name: tx("Expert"), hint: "" },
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
export const STAGE_TEXT: Record<StageState, string> = { done: tx("Done"), now: tx("In progress"), todo: tx("To do") };
export type NavItem = { id: string; label: string; icon: string; stage?: StageState; stageNote?: string; /** Free trial: part of the Enterprise full report */ locked?: boolean };
export type NavGroup = { grp: string; items: NavItem[] };

// Admin portal (Programme Admin, HR Head, Facilitator) — grouped Overview, Setup, Assessment,
// Analysis, Planning, Edstellar, Settings. Each role sees only the items its RBAC row allows
// (navForRole); the Facilitator effectively sees Focus Groups only.
export const ADMIN_NAV: NavGroup[] = [
  { grp: tx("Overview"), items: [
    { id: "getting_started", label: tx("Getting started"), icon: "check" },
    { id: "dashboard", label: tx("Dashboard"), icon: "dashboard" },
    { id: "analytics", label: tx("Analytics"), icon: "target" },
  ]},
  { grp: tx("Setup"), items: [
    { id: "setup", label: tx("Organisation Setup"), icon: "building" },
    { id: "import", label: tx("Data Import"), icon: "upload" },
    { id: "framework", label: tx("Framework"), icon: "layers" },
  ]},
  { grp: tx("Assessment"), items: [
    { id: "survey", label: tx("Survey"), icon: "clipboard" },
    // Super Admin / Admin only: rate any employee on the manager's behalf (no manager dependency).
    { id: "mgr_assess", label: tx("Manager ratings"), icon: "clipboard" },
    // Optional stages: shown only when an owner switched them on in Organisation Setup (hiddenViews).
    { id: "other_assessments", label: tx("Other Assessments"), icon: "clipboard" },
    { id: "fgd", label: tx("Focus Groups"), icon: "messages" },
  ]},
  { grp: tx("Analysis"), items: [
    { id: "consolidation", label: tx("Consolidation"), icon: "list" },
    { id: "gaps", label: tx("Gap Analysis"), icon: "target" },
    { id: "tna", label: tx("TNA Report"), icon: "file" },
    { id: "tni", label: tx("TNI & Programmes"), icon: "list" },
  ]},
  { grp: tx("Planning"), items: [
    { id: "idp", label: tx("Development Plans"), icon: "users" },
    { id: "paths", label: tx("Learning Paths"), icon: "grad" },
    { id: "roadmap", label: tx("Roadmap"), icon: "route" },
    { id: "calendar", label: tx("Training Calendar"), icon: "calendar" },
  ]},
  { grp: tx("Edstellar"), items: [
    { id: "services", label: tx("Edstellar Services"), icon: "layers" },
  ]},
  { grp: tx("Settings"), items: [
    { id: "calibration", label: tx("Rating Calibration"), icon: "target" },
    // Super Admin / Admin only: calibrate / send back ratings (no Department Head dependency).
    { id: "dh_calibration", label: tx("Calibrate ratings"), icon: "target" },
    { id: "ai", label: tx("AI & Deployment"), icon: "cpu" },
    { id: "access", label: tx("Users & Access"), icon: "users" },
    { id: "activity", label: tx("Activity Log"), icon: "list" },
  ]},
];

/** Admin-menu items only the organisation owners (Super Admin / Admin) see. */
const OWNER_ONLY_VIEWS = new Set(["getting_started", "mgr_assess", "dh_calibration"]);

/** RBAC row (minimum view) that gates each admin menu item (BRD §11.3). */
export const ADMIN_NAV_PERM: Record<string, Action> = {
  dashboard: "dashboard.view",
  analytics: "analytics.view",
  setup: "org.setup",
  import: "data.import",
  framework: "framework.lock",
  survey: "survey.configure",
  other_assessments: "survey.configure",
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
  { grp: tx("My team"), items: [
    { id: "mgr_home", label: tx("Team overview"), icon: "dashboard" },
    { id: "mgr_assess", label: tx("Team assessments"), icon: "clipboard" },
    { id: "mgr_gaps", label: tx("Team gaps"), icon: "target" },
    { id: "mgr_plans", label: tx("Team plans"), icon: "users" },
    { id: "mgr_paths", label: tx("Team learning paths"), icon: "grad" },
  ]},
];

// Department Head portal (BRD v2.1 §11) — opens on Department overview; adds Rating calibration,
// with Department gaps, plans and learning paths. "dh_assess" is no longer a menu item but its
// route stays reachable (PORTAL_EXTRA_VIEWS) for in-screen links.
export const DEPARTMENT_NAV: NavGroup[] = [
  { grp: tx("My department"), items: [
    { id: "dh_home", label: tx("Department overview"), icon: "dashboard" },
    { id: "dh_calibration", label: tx("Rating calibration"), icon: "target" },
    { id: "dh_gaps", label: tx("Department gaps"), icon: "target" },
    { id: "dh_plans", label: tx("Department plans"), icon: "users" },
    { id: "dh_paths", label: tx("Department learning paths"), icon: "grad" },
  ]},
];

// Employee portal — opens on My assessment.
export const EMPLOYEE_NAV: NavGroup[] = [
  { grp: tx("My development"), items: [
    { id: "me_survey", label: tx("My assessment"), icon: "clipboard" },
    { id: "me_gaps", label: tx("My skills & gaps"), icon: "target" },
    { id: "me_plan", label: tx("My development plan"), icon: "users" },
    { id: "me_path", label: tx("My learning path"), icon: "grad" },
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
      if (OWNER_ONLY_VIEWS.has(i.id)) return isFullAccess(role); // organisation owners only
      const a = ADMIN_NAV_PERM[i.id]; return !a || can(role, a, "V");
    }) }))
    .filter((g) => g.items.length > 0);
}

/** Views left out of this cycle's flow by the Organisation Setup cycle-design answers. */
export function hiddenViews(flow: { focusGroups: boolean; otherAssessments: boolean }): Set<string> {
  const h = new Set<string>();
  if (!flow.focusGroups) h.add("fgd");
  if (!flow.otherAssessments) h.add("other_assessments");
  return h;
}

/** A role's menu with the stages this cycle doesn't run removed. */
export function navForCycle(role: Role, flow: { focusGroups: boolean; otherAssessments: boolean }): NavGroup[] {
  const hidden = hiddenViews(flow);
  return navForRole(role)
    .map((g) => ({ ...g, items: g.items.filter((i) => !hidden.has(i.id)) }))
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
  dh_assess: tx("Team assessments"),
};

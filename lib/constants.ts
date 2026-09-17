// Shared constants — roles, portals, currencies, criticality, proficiency scale, nav.
// SQLite has no enums, so these string unions are the single source of truth, validated
// with zod at API boundaries.

// --- Roles (BRD §3 / §11.1) ---
export const ROLE_LIST = [
  "PROGRAM_ADMIN",
  "HR_HEAD",
  "DEPT_HEAD",
  "MANAGER",
  "EMPLOYEE",
  "FACILITATOR",
] as const;
export type Role = (typeof ROLE_LIST)[number];

export type Portal = "admin" | "manager" | "employee";
export type ScopeKind = "org" | "department" | "team" | "own" | "sessions";

export const ROLE_META: Record<Role, { label: string; portal: Portal; scope: ScopeKind; short: string }> = {
  PROGRAM_ADMIN: { label: "Programme Admin", portal: "admin", scope: "org", short: "Admin" },
  HR_HEAD: { label: "HR Head", portal: "admin", scope: "org", short: "HR Head" },
  DEPT_HEAD: { label: "Department Head", portal: "manager", scope: "department", short: "Dept Head" },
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

// --- Proficiency scale (five-level; HSBC/enterprise 1–5). ---
export const PROFICIENCY_SCALE: { level: number; name: string; descriptor: string }[] = [
  { level: 1, name: "Awareness", descriptor: "Aware of the concept; needs guidance" },
  { level: 2, name: "Working", descriptor: "Applies with support in routine cases" },
  { level: 3, name: "Practitioner", descriptor: "Works independently across most cases" },
  { level: 4, name: "Advanced", descriptor: "Handles complex, non-routine cases confidently" },
  { level: 5, name: "Expert", descriptor: "Leads and coaches others; handles novel cases" },
];
export const LEVEL_NAME = ["", "Awareness", "Working", "Practitioner", "Advanced", "Expert"];
export const MAX_LEVEL = 5;

// --- Activity-log categories (BRD §8.2 Activity Log) ---
export const ACTIVITY_CATEGORIES = [
  "Setup", "Data Import", "Framework", "Survey", "Assessment", "Focus Groups",
  "Report", "Roadmap", "Calendar", "Budget", "Access",
] as const;

// --- Navigation (ported from prototype NAV / MGR_NAV / EMP_NAV) ---
export type NavItem = { id: string; label: string; icon: string; stage?: "done" | "now" | "todo" };
export type NavGroup = { grp: string; items: NavItem[] };

// Admin portal (Programme Admin, HR Head, Facilitator)
export const ADMIN_NAV: NavGroup[] = [
  { grp: "Overview", items: [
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
    { id: "ai", label: "AI & Deployment", icon: "cpu" },
    { id: "access", label: "Users & Access", icon: "users" },
    { id: "activity", label: "Activity Log", icon: "list" },
  ]},
];

// Manager / Department Head portal
export const MANAGER_NAV: NavGroup[] = [
  { grp: "My team", items: [
    { id: "mgr_home", label: "Team overview", icon: "dashboard" },
    { id: "mgr_assess", label: "Team assessments", icon: "clipboard" },
    { id: "mgr_gaps", label: "Team gaps", icon: "target" },
    { id: "mgr_plans", label: "Team plans", icon: "users" },
    { id: "mgr_paths", label: "Team learning paths", icon: "grad" },
  ]},
];

// Employee portal
export const EMPLOYEE_NAV: NavGroup[] = [
  { grp: "My development", items: [
    { id: "me_survey", label: "My assessment", icon: "clipboard" },
    { id: "me_gaps", label: "My skills & gaps", icon: "target" },
    { id: "me_plan", label: "My development plan", icon: "users" },
    { id: "me_path", label: "My learning path", icon: "grad" },
  ]},
];

export function navForPortal(portal: Portal): NavGroup[] {
  if (portal === "employee") return EMPLOYEE_NAV;
  if (portal === "manager") return MANAGER_NAV;
  return ADMIN_NAV;
}

export function homeForPortal(portal: Portal): string {
  if (portal === "employee") return "me_survey";
  if (portal === "manager") return "mgr_home";
  return "dashboard";
}

// Flat label lookup for breadcrumbs.
export const NAV_LABELS: Record<string, string> = Object.fromEntries(
  [...ADMIN_NAV, ...MANAGER_NAV, ...EMPLOYEE_NAV].flatMap((g) => g.items.map((i) => [i.id, i.label]))
);

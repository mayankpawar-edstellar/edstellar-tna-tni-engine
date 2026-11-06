// Per-view metadata (title, subtitle, icon, and the "what this will do" list for stubbed
// modules). Descriptions ported from the prototype so placeholders read the same. As each
// pipeline phase is built, its view swaps a real module component for the placeholder.

export interface ModuleMeta {
  title: string;
  subtitle: string;
  icon: string;
  will?: string[];
}

export const MODULE_META: Record<string, ModuleMeta> = {
  // --- Admin: Overview ---
  getting_started: { title: "Getting started", icon: "check",
    subtitle: "Add admins, job titles, employees and competencies to set the organisation up for its cycle." },
  dashboard: { title: "Cycle overview", icon: "dashboard",
    subtitle: "The framework, the workforce it applies to, and the highlights of this cycle." },
  analytics: { title: "Analytics", icon: "target",
    subtitle: "Illustrative cycle-over-cycle trends and programme impact — labelled illustrative in a single-cycle engagement.",
    will: ["Multi-period gap trends", "Domain-gap movement", "Programme impact (observed change)", "Skills movers & sticky gaps"] },

  // --- Admin: Setup ---
  setup: { title: "Organisation Setup", icon: "building",
    subtitle: "Dynamic, template-driven organisation setup. Field sets adapt to organisation type; business unit is required only where a BU layer exists.",
    will: ["Industry & structure classifiers", "Template-composed field sets", "Controlled custom fields", "JD & competency-framework import"] },
  import: { title: "Data Import", icon: "upload",
    subtitle: "Three import methods with a sanitisation rule engine and a dry-run preview before anything is applied.",
    will: ["Excel import with instant preview", "HRIS sync", "Manual entry", "Sanitisation rules + audit"] },
  framework: { title: "Framework", icon: "layers",
    subtitle: "Ingested from job descriptions and the client competency framework, then locked and versioned as the reference spine.",
    will: ["Skills dictionary", "Role-to-skill map with required levels", "Competency alignment", "Sign-off & version lock"] },

  // --- Admin: Assessment ---
  survey: { title: "Survey", icon: "clipboard",
    subtitle: "Self and manager assessment across the workforce, auto-built from the locked framework (proficiency only).",
    will: ["Per-role instrument", "Completion tracking by department & manager", "Automated reminders", "Skills Matrix output"] },
  fgd: { title: "Focus Groups", icon: "messages",
    subtitle: "Facilitated focus groups across a client-selected sample of the workforce, with taxonomy-mapped structured notes.",
    will: ["Participant grouping", "Structured note template", "AI theme synthesis", "Triangulation against survey"] },

  // --- Admin: Analysis ---
  consolidation: { title: "Consolidation & Triangulation", icon: "list",
    subtitle: "Every capability signal — self, manager, focus groups and employee requests — reconciled into one deduplicated, source-traced set of needs.",
    will: ["Per-person consolidation", "Corroborate / contradict / extend", "Root-cause tags", "Net-new need handling"] },
  gaps: { title: "Gap Analysis", icon: "target",
    subtitle: "Skill, competency and perception gaps with role-by-item matrices, filterable across the hierarchy with drill-down.",
    will: ["Three gap types", "Role-by-item matrices", "Filter & drill-down", "Carried-through filters on export"] },
  tna: { title: "TNA Report", icon: "file",
    subtitle: "Needs ranked purely by the importance of the skills gap, with the perception-gap and triangulation findings.",
    will: ["Weighted ranking (gap importance only)", "Composable sections", "AI narrative in Draft", "Approve & lock"] },
  tni: { title: "TNI & Programmes", icon: "list",
    subtitle: "Deduplicated programme demand items with headcount and priority, linked back to constituent needs.",
    will: ["Two-mode deduplication", "Programme demand items", "Audience segmentation", "TNI report"] },

  // --- Admin: Planning ---
  idp: { title: "Development Plans", icon: "users",
    subtitle: "Individual development plans, rolled up cleanly to department and organisation level.",
    will: ["Individual plans", "Department roll-up", "Organisation roll-up", "One source, three views"] },
  paths: { title: "Learning Paths", icon: "grad",
    subtitle: "AI-personalised, sequenced learning paths per employee, paced against available training capacity.",
    will: ["Sequenced interventions", "Prerequisite ordering", "Capacity-aware pacing", "Accept / Modify / Manual control"] },
  roadmap: { title: "Roadmap", icon: "route",
    subtitle: "Twelve-month sequenced plan of programme demand items, with an optional budgeting layer.",
    will: ["Priority sequencing", "Dependency handling", "Optional budget slider", "Feeds the calendar"] },
  calendar: { title: "Training Calendar", icon: "calendar",
    subtitle: "Draft, constrained, then locked. Quarter board, month calendar and a spanning Gantt.",
    will: ["Draft → constraints → lock", "Spanning Gantt + month grid", "Per-session modify & status", "Export + LMS-sync hook"] },

  // --- Admin: Edstellar / Settings ---
  services: { title: "Edstellar Services", icon: "layers",
    subtitle: "A needs-to-offering bridge: connects the cycle's identified needs to Edstellar's offerings. Not a marketplace.",
    will: ["Catalogue of offerings", "Recommended-for-you from real gaps", "Requirements request form", "Submission logged"] },
  ai: { title: "AI & Deployment", icon: "cpu",
    subtitle: "Where the model runs and how AI is used. Every AI step is Accept / Modify / Manual, with a No-AI mode.",
    will: ["Deployment mode: Standard / Private-AI / No-AI", "Per-step human-in-the-loop control", "Anonymise-at-the-boundary", "Full AI audit trail"] },
  calibration: { title: "Rating Calibration — oversight", icon: "target",
    subtitle: "HR-level oversight of every rating calibration department heads make this cycle: volume, direction and a per-head breakdown, so new authority carries its own oversight." },
  access: { title: "Users & Access", icon: "users",
    subtitle: "Role-based access with row-level data scope: managers see their team, department heads their department.",
    will: ["Role & scope matrix", "Row-level data scope", "Approval routes", "Audit log"] },
  activity: { title: "Activity Log", icon: "list",
    subtitle: "An immutable audit feed of key actions across the cycle — who did what, and when.",
    will: ["Every data mutation", "Actor · timestamp · before/after", "Filter by area & actor", "Exportable for review"] },

  // --- Manager portal ---
  mgr_home: { title: "Team overview", icon: "dashboard", subtitle: "Your team's assessment status, gaps and plans at a glance." },
  mgr_assess: { title: "Team assessments", icon: "clipboard", subtitle: "Rate each of your direct reports on the same instrument (Team Assessments)." },
  mgr_gaps: { title: "Team gaps", icon: "target", subtitle: "Skill and competency gaps for your direct reports, with drill-down." },
  mgr_plans: { title: "Team plans", icon: "users", subtitle: "Review and edit development plans for your team." },
  mgr_paths: { title: "Team learning paths", icon: "grad", subtitle: "Review and edit sequenced learning paths for your team." },

  // --- Department Head portal (BRD §3/§6.4b, v1.9) ---
  dh_home: { title: "Department overview", icon: "dashboard", subtitle: "Every team under you, in one place — with the managers who rate them." },
  dh_assess: { title: "Team assessments", icon: "clipboard", subtitle: "Every employee in your department and the state of their assessment — open anyone to review and calibrate." },
  dh_calibration: { title: "Rating calibration", icon: "target", subtitle: "Review your managers' ratings and calibrate for consistency across teams — attributed, non-blocking, on the record." },
  dh_gaps: { title: "Department gaps", icon: "target", subtitle: "Shared development areas across every team in your department." },
  dh_plans: { title: "Department plans", icon: "users", subtitle: "Review and adjust development plans for anyone in your department." },
  dh_paths: { title: "Department learning paths", icon: "grad", subtitle: "Accept or modify the AI-suggested learning path for anyone in your department." },

  // --- Employee portal ---
  me_survey: { title: "My assessment", icon: "clipboard", subtitle: "Complete your self-assessment and development requests." },
  me_gaps: { title: "My skills & gaps", icon: "target", subtitle: "Your current proficiency against the level your role requires." },
  me_plan: { title: "My development plan", icon: "users", subtitle: "Your individual development plan for this cycle." },
  me_path: { title: "My learning path", icon: "grad", subtitle: "Your sequenced learning path, paced to your available training days." },
};

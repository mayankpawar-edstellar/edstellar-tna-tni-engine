import { tx } from "@/lib/i18n/config";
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
  getting_started: { title: tx("Getting started"), icon: "check",
    subtitle: tx("Add admins, job titles, employees and competencies to set the organisation up for its cycle.") },
  dashboard: { title: tx("Cycle overview"), icon: "dashboard",
    subtitle: tx("The framework, the workforce it applies to, and the highlights of this cycle.") },
  analytics: { title: tx("Analytics"), icon: "target",
    subtitle: tx("Illustrative cycle-over-cycle trends and programme impact — labelled illustrative in a single-cycle engagement."),
    will: [tx("Multi-period gap trends"), tx("Domain-gap movement"), tx("Programme impact (observed change)"), tx("Skills movers & sticky gaps")] },

  // --- Admin: Setup ---
  setup: { title: tx("Organisation Setup"), icon: "building",
    subtitle: tx("Dynamic, template-driven organisation setup. Field sets adapt to organisation type; business unit is required only where a BU layer exists."),
    will: [tx("Industry & structure classifiers"), tx("Template-composed field sets"), tx("Controlled custom fields"), tx("JD & competency-framework import")] },
  import: { title: tx("Data Import"), icon: "upload",
    subtitle: tx("Three import methods with a sanitisation rule engine and a dry-run preview before anything is applied."),
    will: [tx("Excel import with instant preview"), tx("HRIS sync"), tx("Manual entry"), tx("Sanitisation rules + audit")] },
  framework: { title: tx("Framework"), icon: "layers",
    subtitle: tx("Ingested from job descriptions and the client competency framework, then locked and versioned as the reference spine."),
    will: [tx("Skills dictionary"), tx("Role-to-skill map with required levels"), tx("Competency alignment"), tx("Sign-off & version lock")] },

  // --- Admin: Assessment ---
  survey: { title: tx("Survey"), icon: "clipboard",
    subtitle: tx("Self and manager assessment across the workforce, auto-built from the locked framework (proficiency only)."),
    will: [tx("Per-role instrument"), tx("Completion tracking by department & manager"), tx("Automated reminders"), tx("Skills Matrix output")] },
  other_assessments: { title: tx("Other Assessments"), icon: "clipboard",
    subtitle: tx("Assessments outside the skills survey (MBTI, DiSC, Edstellar assessment services or your own), planned and tracked for this cycle."),
    will: [tx("MBTI and DiSC"), tx("Edstellar assessment services"), tx("Custom assessments"), tx("Status and results tracking")] },
  fgd: { title: tx("Focus Groups"), icon: "messages",
    subtitle: tx("Facilitated focus groups across a client-selected sample of the workforce, with taxonomy-mapped structured notes."),
    will: [tx("Participant grouping"), tx("Structured note template"), tx("AI theme synthesis"), tx("Triangulation against survey")] },

  // --- Admin: Analysis ---
  consolidation: { title: tx("Consolidation & Triangulation"), icon: "list",
    subtitle: tx("Every capability signal — self, manager, focus groups and employee requests — reconciled into one deduplicated, source-traced set of needs."),
    will: [tx("Per-person consolidation"), tx("Corroborate / contradict / extend"), tx("Root-cause tags"), tx("Net-new need handling")] },
  gaps: { title: tx("Gap Analysis"), icon: "target",
    subtitle: tx("Skill, competency and perception gaps with role-by-item matrices, filterable across the hierarchy with drill-down."),
    will: [tx("Three gap types"), tx("Role-by-item matrices"), tx("Filter & drill-down"), tx("Carried-through filters on export")] },
  tna: { title: tx("TNA Report"), icon: "file",
    subtitle: tx("Needs ranked purely by the importance of the skills gap, with the perception-gap and triangulation findings."),
    will: [tx("Weighted ranking (gap importance only)"), tx("Composable sections"), tx("AI narrative in Draft"), tx("Approve & lock")] },
  tni: { title: tx("TNI & Programmes"), icon: "list",
    subtitle: tx("Deduplicated programme demand items with headcount and priority, linked back to constituent needs."),
    will: [tx("Two-mode deduplication"), tx("Programme demand items"), tx("Audience segmentation"), tx("TNI report")] },

  // --- Admin: Planning ---
  idp: { title: tx("Development Plans"), icon: "users",
    subtitle: tx("Individual development plans, rolled up cleanly to department and organisation level."),
    will: [tx("Individual plans"), tx("Department roll-up"), tx("Organisation roll-up"), tx("One source, three views")] },
  paths: { title: tx("Learning Paths"), icon: "grad",
    subtitle: tx("AI-personalised, sequenced learning paths per employee, paced against available training capacity."),
    will: [tx("Sequenced interventions"), tx("Prerequisite ordering"), tx("Capacity-aware pacing"), tx("Accept / Modify / Manual control")] },
  roadmap: { title: tx("Roadmap"), icon: "route",
    subtitle: tx("Twelve-month sequenced plan of programme demand items, with an optional budgeting layer."),
    will: [tx("Priority sequencing"), tx("Dependency handling"), tx("Optional budget slider"), tx("Feeds the calendar")] },
  calendar: { title: tx("Training Calendar"), icon: "calendar",
    subtitle: tx("Draft, constrained, then locked. Quarter board, month calendar and a spanning Gantt."),
    will: [tx("Draft → constraints → lock"), tx("Spanning Gantt + month grid"), tx("Per-session modify & status"), tx("Export + LMS-sync hook")] },

  // --- Admin: Edstellar / Settings ---
  services: { title: tx("Edstellar Services"), icon: "layers",
    subtitle: tx("A needs-to-offering bridge: connects the cycle's identified needs to Edstellar's offerings. Not a marketplace."),
    will: [tx("Catalogue of offerings"), tx("Recommended-for-you from real gaps"), tx("Requirements request form"), tx("Submission logged")] },
  ai: { title: tx("AI & Deployment"), icon: "cpu",
    subtitle: tx("Where the model runs and how AI is used. Every AI step is Accept / Modify / Manual, with a No-AI mode."),
    will: [tx("Deployment mode: Standard / Private-AI / No-AI"), tx("Per-step human-in-the-loop control"), tx("Anonymise-at-the-boundary"), tx("Full AI audit trail")] },
  calibration: { title: tx("Rating Calibration — oversight"), icon: "target",
    subtitle: tx("HR-level oversight of every rating calibration department heads make this cycle: volume, direction and a per-head breakdown, so new authority carries its own oversight.") },
  access: { title: tx("Users & Access"), icon: "users",
    subtitle: tx("Role-based access with row-level data scope: managers see their team, department heads their department."),
    will: [tx("Role & scope matrix"), tx("Row-level data scope"), tx("Approval routes"), tx("Audit log")] },
  activity: { title: tx("Activity Log"), icon: "list",
    subtitle: tx("An immutable audit feed of key actions across the cycle — who did what, and when."),
    will: [tx("Every data mutation"), tx("Actor · timestamp · before/after"), tx("Filter by area & actor"), tx("Exportable for review")] },

  // --- Manager portal ---
  mgr_home: { title: tx("Team overview"), icon: "dashboard", subtitle: tx("Your team's assessment status, gaps and plans at a glance.") },
  mgr_assess: { title: tx("Team assessments"), icon: "clipboard", subtitle: tx("Rate each of your direct reports on the same instrument (Team Assessments).") },
  mgr_gaps: { title: tx("Team gaps"), icon: "target", subtitle: tx("Skill and competency gaps for your direct reports, with drill-down.") },
  mgr_plans: { title: tx("Team plans"), icon: "users", subtitle: tx("Review and edit development plans for your team.") },
  mgr_paths: { title: tx("Team learning paths"), icon: "grad", subtitle: tx("Review and edit sequenced learning paths for your team.") },

  // --- Department Head portal (BRD §3/§6.4b, v1.9) ---
  dh_home: { title: tx("Department overview"), icon: "dashboard", subtitle: tx("Every team under you, in one place — with the managers who rate them.") },
  dh_assess: { title: tx("Team assessments"), icon: "clipboard", subtitle: tx("Every employee in your department and the state of their assessment — open anyone to review and calibrate.") },
  dh_calibration: { title: tx("Rating calibration"), icon: "target", subtitle: tx("Review your managers' ratings and calibrate for consistency across teams — attributed, non-blocking, on the record.") },
  dh_gaps: { title: tx("Department gaps"), icon: "target", subtitle: tx("Shared development areas across every team in your department.") },
  dh_plans: { title: tx("Department plans"), icon: "users", subtitle: tx("Review and adjust development plans for anyone in your department.") },
  dh_paths: { title: tx("Department learning paths"), icon: "grad", subtitle: tx("Accept or modify the AI-suggested learning path for anyone in your department.") },

  // --- Employee portal ---
  me_survey: { title: tx("My assessment"), icon: "clipboard", subtitle: tx("Complete your self-assessment and development requests.") },
  me_gaps: { title: tx("My skills & gaps"), icon: "target", subtitle: tx("Your current proficiency against the level your role requires.") },
  me_plan: { title: tx("My development plan"), icon: "users", subtitle: tx("Your individual development plan for this cycle.") },
  me_path: { title: tx("My learning path"), icon: "grad", subtitle: tx("Your sequenced learning path, paced to your available training days.") },
};

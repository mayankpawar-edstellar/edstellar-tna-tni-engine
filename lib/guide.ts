// Guided-workspace copy: the stage list shown in the step bar / checklist, and a short tip per screen.
import type { StageState } from "@/lib/constants";

export interface GuideStage { id: string; label: string; state: StageState; revision?: boolean }

/** Menu view a pipeline stage lives on (Survey analysis is a tab of the Survey screen). */
export const stageHref = (id: string) => "/" + (id === "survey_analysis" ? "survey" : id);

export const VIEW_TIPS: Record<string, string> = {
  dashboard: "Start with the pipeline: the first stage that isn't Done is where the cycle needs you next.",
  analytics: "Filter by department first — organisation-wide averages can hide a hotspot.",
  setup: "Industry templates pre-fill bands and fields; every value stays editable until the framework is locked.",
  import: "Run the dry-run before applying — nothing is written until every flagged row has a decision.",
  framework: "Resolve the flag queue before locking. Only the HR Head can lock, and the lock freezes the ruler everyone is measured against.",
  survey: "Self and manager ratings are collected independently — that's what makes the perception gap measurable.",
  fgd: "Capture evidence, never names. Themes that contradict the survey usually point to a process or tool, not a skill.",
  calibration: "Calibration always needs a reason, and the original rating is kept for audit.",
  consolidation: "Every need carries its receipts — self, manager and focus-group sources are shown side by side.",
  gaps: "Click the darkest cell in the heatmap to see exactly who is behind the average.",
  tna: "The AI narrative only describes computed numbers. The HR Head approves and locks the report.",
  tni: "Programmes are ranked by priority score, not by request volume. Contradicted themes route to non-training owners.",
  idp: "Plans are pre-filled from each person's gap profile; the manager confirms the rest.",
  paths: "The AI proposes the sequence — every step can be accepted, modified or replaced.",
  roadmap: "Turn on budgeting to see which programmes fit the pot and which defer.",
  calendar: "Add blackout windows before generating; lock the calendar to enable CSV, iCal and LMS export.",
  services: "Request Edstellar delivery for any programme straight from here.",
  ai: "Every AI step is human-in-the-loop and audited, whichever deployment mode you choose.",
  access: "Roles decide screens; scope (own / team / department) decides rows.",
  activity: "Every meaningful action in the cycle is recorded here and cannot be edited.",
  mgr_home: "Start with team members who haven't been rated yet.",
  mgr_assess: "Rate what you observe at work, independently of the employee's self-rating.",
  me_survey: "Half-steps (2.5, 3.5) are fine when you're between two levels.",
  me_gaps: "Your gap is your role's required level minus your manager's rating.",
  dh_home: "Outlier ratings in your department appear in Rating calibration.",
  dh_calibration: "Calibrate only with evidence — the reason is visible to HR.",
};

export const DEFAULT_TIP = "Use the checklist to jump to any stage; the next stage unlocks once the current one passes its gate.";

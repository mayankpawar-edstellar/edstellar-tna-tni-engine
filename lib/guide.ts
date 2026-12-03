// Guided-workspace copy: the stage list shown in the step bar / checklist, and a short tip per screen.
import type { StageState } from "@/lib/constants";
import { tx } from "@/lib/i18n/config";

/** optional: a stage that never blocks the path (Other Assessments), so it is never "up next". */
export interface GuideStage { id: string; label: string; state: StageState; revision?: boolean; optional?: boolean }

/** Menu view a pipeline stage lives on (Survey analysis is a tab of the Survey screen). */
export const stageHref = (id: string) => "/" + (id === "survey_analysis" ? "survey" : id);

export const VIEW_TIPS: Record<string, string> = {
  dashboard: tx("Start with the pipeline: the first stage that isn't Done is where the cycle needs you next."),
  analytics: tx("Filter by department first — organisation-wide averages can hide a hotspot."),
  setup: tx("Industry templates pre-fill bands and fields; every value stays editable until the framework is locked."),
  import: tx("Run the dry-run before applying — nothing is written until every flagged row has a decision."),
  framework: tx("Resolve the flag queue before locking. Only the HR Head can lock, and the lock freezes the ruler everyone is measured against."),
  survey: tx("Self and manager ratings are collected independently — that's what makes the perception gap measurable."),
  fgd: tx("Capture evidence, never names. Themes that contradict the survey usually point to a process or tool, not a skill."),
  calibration: tx("Calibration always needs a reason, and the original rating is kept for audit."),
  consolidation: tx("Every need carries its receipts — self, manager and focus-group sources are shown side by side."),
  gaps: tx("Click the darkest cell in the heatmap to see exactly who is behind the average."),
  tna: tx("The AI narrative only describes computed numbers. The HR Head approves and locks the report."),
  tni: tx("Programmes are ranked by priority score, not by request volume. Contradicted themes route to non-training owners."),
  idp: tx("Plans are pre-filled from each person's gap profile; the manager confirms the rest."),
  paths: tx("The AI proposes the sequence — every step can be accepted, modified or replaced."),
  roadmap: tx("Turn on budgeting to see which programmes fit the pot and which defer."),
  calendar: tx("Add blackout windows before generating; lock the calendar to enable CSV, iCal and LMS export."),
  other_assessments: tx("Optional: plan MBTI, DiSC or Edstellar assessments here. Record aggregate results only; they never change the gap ranking."),
  services: tx("Request Edstellar delivery for any programme straight from here."),
  ai: tx("Every AI step is human-in-the-loop and audited, whichever deployment mode you choose."),
  access: tx("Roles decide screens; scope (own / team / department) decides rows."),
  activity: tx("Every meaningful action in the cycle is recorded here and cannot be edited."),
  mgr_home: tx("Start with team members who haven't been rated yet."),
  mgr_assess: tx("Rate what you observe at work, independently of the employee's self-rating."),
  me_survey: tx("Half-steps (2.5, 3.5) are fine when you're between two levels."),
  me_gaps: tx("Your gap is your role's required level minus your manager's rating."),
  dh_home: tx("Outlier ratings in your department appear in Rating calibration."),
  dh_calibration: tx("Calibrate only with evidence — the reason is visible to HR."),
};

export const DEFAULT_TIP = tx("Use the checklist to jump to any stage; the next stage unlocks once the current one passes its gate.");

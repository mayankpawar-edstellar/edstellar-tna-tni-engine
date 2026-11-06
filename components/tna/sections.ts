// TNA Report composition (BRD v2.1 §8.1) — client-safe section catalogue shared by the report view,
// the API (validation of the section selection) and the report model.
export interface ReportSection { id: string; title: string; mandatory?: boolean; defaultOff?: boolean }

/** Contents, in order. Mandatory sections cannot be unticked; Learning Investment is off by default. */
export const REPORT_SECTIONS: ReportSection[] = [
  { id: "cover", title: "Cover and governance", mandatory: true },
  { id: "exec", title: "Executive Overview", mandatory: true },
  { id: "context", title: "Business and Strategic Context" },
  { id: "method", title: "Scope and Methodology" },
  { id: "workforce", title: "Workforce Snapshot" },
  { id: "roles", title: "Role and Criticality" },
  { id: "skillsfw", title: "Skills Framework" },
  { id: "compfw", title: "Competencies Framework" },
  { id: "skillgap", title: "Skill Gap Analysis" },
  { id: "compgap", title: "Competency Gap Analysis" },
  { id: "perception", title: "Perception Gap" },
  { id: "triangulation", title: "Triangulation Findings" },
  { id: "netnew", title: "Net-New Needs Surfaced" },
  { id: "nontraining", title: "Non-Training Interventions" },
  { id: "needs", title: "Prioritised Needs" },
  { id: "investment", title: "Learning Investment", defaultOff: true },
  { id: "roadmap", title: "Roadmap and 30-60-90" },
  { id: "risks", title: "Assumptions and Risks" },
  { id: "next", title: "Next Steps / Conclusion", mandatory: true },
];

export const MANDATORY_SECTIONS = new Set(REPORT_SECTIONS.filter((s) => s.mandatory).map((s) => s.id));
export const DEFAULT_EXCLUDED = REPORT_SECTIONS.filter((s) => s.defaultOff).map((s) => s.id);

/** Parse TnaReport.excludedSectionsJson (null → defaults); mandatory ids are never excluded. */
export function parseExcluded(json: string | null | undefined): string[] {
  let ids: string[] = DEFAULT_EXCLUDED;
  if (json) { try { const v = JSON.parse(json); if (Array.isArray(v)) ids = v.filter((x) => typeof x === "string"); } catch { /* defaults */ } }
  const known = new Set(REPORT_SECTIONS.map((s) => s.id));
  return ids.filter((id) => known.has(id) && !MANDATORY_SECTIONS.has(id));
}

// TNA Report composition (BRD v2.1 §8.1) — client-safe section catalogue shared by the report view,
// the API (validation of the section selection) and the report model.
import { tx } from "@/lib/i18n/config";

export interface ReportSection { id: string; title: string; mandatory?: boolean; defaultOff?: boolean }

/** Contents, in order. Mandatory sections cannot be unticked; Learning Investment is off by default. */
export const REPORT_SECTIONS: ReportSection[] = [
  { id: "cover", title: tx("Cover and governance"), mandatory: true },
  { id: "exec", title: tx("Executive Overview"), mandatory: true },
  { id: "context", title: tx("Business and Strategic Context") },
  { id: "method", title: tx("Scope and Methodology") },
  { id: "workforce", title: tx("Workforce Snapshot") },
  { id: "roles", title: tx("Role and Criticality") },
  { id: "skillsfw", title: tx("Skills Framework") },
  { id: "compfw", title: tx("Competencies Framework") },
  { id: "skillgap", title: tx("Skill Gap Analysis") },
  { id: "compgap", title: tx("Competency Gap Analysis") },
  { id: "perception", title: tx("Perception Gap") },
  { id: "triangulation", title: tx("Triangulation Findings") },
  { id: "netnew", title: tx("Net-New Needs Surfaced") },
  { id: "nontraining", title: tx("Non-Training Interventions") },
  { id: "needs", title: tx("Prioritised Needs") },
  { id: "investment", title: tx("Learning Investment"), defaultOff: true },
  { id: "roadmap", title: tx("Roadmap and 30-60-90") },
  { id: "risks", title: tx("Assumptions and Risks") },
  { id: "next", title: tx("Next Steps / Conclusion"), mandatory: true },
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

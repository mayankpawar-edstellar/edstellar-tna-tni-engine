// Metadata-driven organisation setup (BRD §7.1). Classifiers compose a field set from
// pre-built templates — NO runtime schema mutation. Ported from the prototype's
// IND_TEMPLATES / IND_PROFILE / CORE_FIELDS and the composeFields/preset helpers.
// Shared by client (wizard) and server (validation), so keep it framework-free.

import { tx } from "@/lib/i18n/config";

export type Requirement = "Required" | "Optional" | "Conditional";

export interface FieldDef {
  f: string;
  req: Requirement;
  src: string;
  ai?: boolean;
  custom?: boolean;
  ci?: number;
}

// Core fields always present (BRD §6.1 required set).
export const CORE_FIELDS: [string, Requirement][] = [
  [tx("Employee ID"), "Required"],
  [tx("Work email"), "Required"],
  [tx("Department"), "Required"],
  [tx("Job level / band"), "Required"],
  [tx("Reporting manager"), "Required"],
  [tx("Consent flag"), "Required"],
];

// Industry → extra fields ([name, requirement, "ai"?]).
export const IND_TEMPLATES: Record<string, [string, Requirement, string?][]> = {
  [tx("Specialty Chemicals")]: [[tx("Plant / Site"), "Optional"], [tx("Shift pattern"), "Optional"], [tx("HSE clearance"), "Optional", "ai"], [tx("Process area"), "Optional"]],
  [tx("Healthcare")]: [[tx("Clinical grade"), "Required"], [tx("Professional registration no."), "Required"], [tx("Ward / Unit"), "Optional"], [tx("Shift pattern"), "Optional"]],
  [tx("Banking & Financial Services")]: [[tx("Regulatory licence"), "Required"], [tx("Branch / Desk"), "Optional"], [tx("Product certifications"), "Optional", "ai"]],
  [tx("Manufacturing")]: [[tx("Plant / Line"), "Optional"], [tx("Shift pattern"), "Optional"], [tx("Safety certification"), "Optional", "ai"]],
  [tx("IT Services")]: [[tx("Practice / Squad"), "Optional"], [tx("Primary tech stack"), "Optional"], [tx("Certifications"), "Optional"]],
  [tx("Pharmaceuticals & Life Sciences")]: [[tx("GxP area"), "Required"], [tx("Professional registration no."), "Optional"], [tx("Site / Facility"), "Optional"], [tx("Shift pattern"), "Optional", "ai"]],
  [tx("Oil, Gas & Energy")]: [[tx("Asset / Field"), "Optional"], [tx("Offshore / Onshore"), "Optional"], [tx("Safety clearance"), "Optional", "ai"], [tx("Shift rotation"), "Optional"]],
  [tx("Retail & Consumer Goods")]: [[tx("Store / Region"), "Optional"], [tx("Format (store/DC/HQ)"), "Optional"], [tx("Certifications"), "Optional", "ai"]],
  [tx("Telecommunications")]: [[tx("Network domain"), "Optional"], [tx("Region / Circle"), "Optional"], [tx("Certifications"), "Optional"]],
  [tx("Automotive")]: [[tx("Plant / Line"), "Optional"], [tx("Shift pattern"), "Optional"], [tx("Quality certification"), "Optional", "ai"]],
  [tx("Logistics & Supply Chain")]: [[tx("Hub / DC"), "Optional"], [tx("Fleet / Warehouse"), "Optional"], [tx("Safety certification"), "Optional", "ai"]],
  [tx("Professional Services")]: [[tx("Practice / Function"), "Optional"], [tx("Client-facing / internal"), "Optional"], [tx("Certifications"), "Optional"]],
  [tx("Public Sector")]: [[tx("Department / Agency"), "Optional"], [tx("Grade / Band"), "Required"], [tx("Security clearance"), "Optional", "ai"]],
};

export const INDUSTRIES = Object.keys(IND_TEMPLATES);

export interface IndProfile {
  structure: string;
  standards: string[];
  vision: string;
  goals: string;
  priorities: string;
}

export const IND_PROFILE: Record<string, IndProfile> = {
  "Specialty Chemicals": { structure: "Multi-BU, multi-site", standards: ["REACH", "ISO 45001", "ISO 14001", "GMP", "Responsible Care"], vision: "To be the safest, most reliable specialty-chemicals producer in the region by 2028.", goals: "1) Zero process-safety incidents. 2) 20% throughput gain via digital operations. 3) Build a bench of plant-ready leaders.", priorities: "Digital operations rollout; process-safety uplift; leadership pipeline for two new sites." },
  "Healthcare": { structure: "Multi-BU, multi-site", standards: ["NABH", "JCI", "HIPAA", "ISO 15189", "Clinical governance"], vision: "To deliver consistently safe, accredited patient care across every unit.", goals: "1) Maintain full accreditation. 2) Close clinical competency gaps in critical care. 3) Strengthen the nursing leadership pipeline.", priorities: "Accreditation readiness; clinical upskilling; patient-safety culture." },
  "Banking & Financial Services": { structure: "Multi-BU, multi-site", standards: ["RBI", "SEBI", "Basel III", "ISO 27001", "AML / KYC"], vision: "To be the most trusted and compliant financial services provider for our customers.", goals: "1) Full regulatory compliance. 2) Digital-first customer service. 3) Risk and credit capability at scale.", priorities: "Regulatory certification; digital banking skills; risk and compliance depth." },
  "Manufacturing": { structure: "Multi-BU, multi-site", standards: ["ISO 9001", "ISO 45001", "OSHA", "Lean / TPM", "IATF 16949"], vision: "To be a lean, quality-led manufacturer with a highly skilled shop floor.", goals: "1) Reduce defects and downtime. 2) Multi-skill the shop floor. 3) Develop first-line production leaders.", priorities: "Quality and reliability; multi-skilling; frontline leadership." },
  "IT Services": { structure: "Flat (no BU)", standards: ["ISO 27001", "SOC 2", "GDPR", "ITIL", "CMMI"], vision: "To be the delivery partner of choice through deep, current technical talent.", goals: "1) Keep skills current with the tech roadmap. 2) Grow cloud and data capability. 3) Build tech leads and architects.", priorities: "Cloud and data upskilling; certification currency; technical leadership." },
  "Pharmaceuticals & Life Sciences": { structure: "Multi-BU, multi-site", standards: ["GMP", "GxP", "FDA 21 CFR", "ISO 13485", "ICH"], vision: "To deliver quality medicines reliably while maintaining full regulatory compliance.", goals: "1) Zero critical quality deviations. 2) Digitise batch and quality records. 3) Build validation and QA depth.", priorities: "Data integrity and GxP training; quality-systems uplift; regulatory readiness." },
  "Oil, Gas & Energy": { structure: "Multi-BU, multi-site", standards: ["ISO 45001", "API", "IADC", "OSHA", "ISO 14001"], vision: "To operate the safest, most efficient assets across the energy portfolio.", goals: "1) Zero process-safety events. 2) Improve asset uptime. 3) Build the next generation of operations leaders.", priorities: "Process-safety competence; asset reliability; energy-transition skills." },
  "Retail & Consumer Goods": { structure: "Multi-site", standards: ["ISO 22000", "PCI DSS", "GDPR", "ISO 9001"], vision: "To lead the market through service, availability and a strong store team.", goals: "1) Lift customer experience scores. 2) Reduce shrink and stockouts. 3) Grow store leaders internally.", priorities: "Customer-experience skills; store operations; retail leadership pipeline." },
  "Telecommunications": { structure: "Multi-BU, multi-site", standards: ["ISO 27001", "TL 9000", "GDPR", "ISO 9001"], vision: "To run resilient, next-generation networks with a future-ready workforce.", goals: "1) Improve network reliability. 2) Build 5G and cloud-network skills. 3) Strengthen field and NOC leadership.", priorities: "Network modernisation skills; cyber and data capability; field-force upskilling." },
  "Automotive": { structure: "Multi-BU, multi-site", standards: ["IATF 16949", "ISO 9001", "VDA", "ISO 45001"], vision: "To build quality vehicles efficiently while transitioning to new mobility.", goals: "1) Improve first-time-right quality. 2) Build EV and software capability. 3) Develop line and plant leaders.", priorities: "Quality-systems competence; EV/software reskilling; manufacturing leadership." },
  "Logistics & Supply Chain": { structure: "Multi-site", standards: ["ISO 28000", "C-TPAT", "ISO 9001", "ISO 45001"], vision: "To move goods safely, on time and at lower cost across the network.", goals: "1) Improve on-time delivery. 2) Reduce safety incidents. 3) Build hub and fleet leaders.", priorities: "Warehouse and fleet safety; digital supply-chain skills; operations leadership." },
  "Professional Services": { structure: "Flat (no BU)", standards: ["ISO 9001", "SOC 2", "GDPR", "ISO 27001"], vision: "To deliver expert client outcomes through deep, current professional talent.", goals: "1) Keep expertise current. 2) Grow client-facing capability. 3) Develop practice leaders.", priorities: "Client-delivery skills; domain-expertise currency; practice leadership." },
  "Public Sector": { structure: "Multi-BU, multi-site", standards: ["ISO 27001", "Accessibility (WCAG)", "Data protection", "ISO 9001"], vision: "To deliver reliable public services with a skilled, accountable workforce.", goals: "1) Improve service delivery. 2) Build digital-government capability. 3) Strengthen leadership and governance.", priorities: "Digital public services; data and security skills; leadership and governance." },
};

export const HIERARCHY_SHAPES: { name: string; desc: string; layers: number }[] = [
  { name: tx("Tall"), desc: tx("Many layers; specialised roles"), layers: 6 },
  { name: tx("Flat"), desc: tx("Few layers; broad roles"), layers: 3 },
  { name: tx("Hybrid"), desc: tx("Mixed by function"), layers: 4 },
];

export const OPERATING_MODELS: { name: string; desc: string }[] = [
  { name: tx("Single-site"), desc: tx("One location; no BU layer") },
  { name: tx("Multi-site"), desc: tx("Multiple sites and business units") },
  { name: tx("Matrix"), desc: tx("Dual reporting across functions") },
];

export const REGIONS = [tx("India"), tx("EU"), tx("US"), tx("UK"), tx("Middle East"), tx("APAC")];
export const SIZE_BANDS = ["< 250", "250–1,000", "1,000–5,000", "5,000–20,000", "20,000+"];

export function presetBands(hierarchy: string): string[] {
  if (hierarchy === "Tall") return ["L1", "L2", "L3", "L4", "L5", "L6"];
  if (hierarchy === "Flat") return ["L1", "L2", "L3"];
  return ["L1", "L2", "L3", "L4"]; // Hybrid
}

/** Compose the visible field set from industry + operating model + custom fields. */
export function composeFields(
  industry: string,
  model: string,
  custom: { f: string; req: Requirement }[] = []
): FieldDef[] {
  const fields: FieldDef[] = [];
  CORE_FIELDS.forEach(([f, req]) => fields.push({ f, req, src: "Core" }));
  if (model === "Multi-site") {
    fields.push({ f: tx("Business Unit"), req: "Required", src: "Model: multi-site" });
    fields.push({ f: tx("Location / Site"), req: "Required", src: "Model: multi-site" });
  } else if (model === "Matrix") {
    fields.push({ f: tx("Business Unit"), req: "Required", src: "Model: matrix" });
    fields.push({ f: tx("Location / Site"), req: "Required", src: "Model: matrix" });
    fields.push({ f: tx("Secondary (dotted-line) manager"), req: "Required", src: "Model: matrix" });
  } else {
    fields.push({ f: tx("Business Unit"), req: "Conditional", src: "Model: single-site" });
  }
  (IND_TEMPLATES[industry] || []).forEach((tp) =>
    fields.push({ f: tp[0], req: tp[1], src: "Industry: " + industry, ai: tp[2] === "ai" })
  );
  custom.forEach((c, i) => fields.push({ f: c.f, req: c.req, src: "Custom", custom: true, ci: i }));
  return fields;
}

export function modelHasBusinessUnits(model: string): boolean {
  return model === "Multi-site" || model === "Matrix";
}

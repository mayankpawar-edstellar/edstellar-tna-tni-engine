import { prisma } from "@/lib/db/prisma";
import { INDUSTRIES } from "@/lib/setup-templates";
import { SetupWizard, type SetupInitial, type Custom } from "@/components/setup/SetupWizard";
import { requireUser } from "@/lib/auth/session";
import { isFullAccess } from "@/lib/auth/rbac";
import { parseSettings } from "@/lib/rules";

function parseOptions(j: string | null): string[] | undefined {
  if (!j) return undefined;
  try { const v = JSON.parse(j); return Array.isArray(v) ? v.map(String) : undefined; } catch { return undefined; }
}

function toDateInput(d: Date | null): string {
  return d ? d.toISOString().slice(0, 10) : "";
}

// Server component: load the current org (if any) and hand initial values to the wizard.
export async function SetupView() {
  const user = await requireUser();
  const org = await prisma.organisation.findFirst({
    orderBy: { createdAt: "desc" },
    include: { jobLevelBands: { orderBy: { rank: "asc" } }, customFields: true },
  });

  const initial: SetupInitial | null = org
    ? {
        name: org.name,
        industry: [org.industry, org.sector].find((x) => !!x && INDUSTRIES.includes(x)) || "",
        hierarchyShape: org.hierarchyShape || "",
        operatingModel: org.operatingModel || (["Single-site", "Multi-site", "Matrix"].includes(org.structureType || "") ? org.structureType! : ""),
        sizeBand: org.sizeBand || "",
        // Declared "employees in scope"; older orgs only had headcount.
        headcount: org.declaredHeadcount ?? (org.headcount || null),
        region: org.region || "India",
        currency: org.currency,
        sponsor: org.sponsor || "",
        programmeOwner: org.programmeOwner || "",
        primaryContact: org.primaryContact || "",
        cycleName: org.cycleName || "",
        cycleStart: toDateInput(org.cycleStart),
        cycleEnd: toDateInput(org.cycleEnd),
        vision: org.vision || "",
        goals: org.goals || "",
        priorities: org.priorities || "",
        standards: org.standardsJson ? (JSON.parse(org.standardsJson) as string[]) : [],
        bands: org.jobLevelBands.map((b) => ({ code: b.code, label: b.name === b.code ? "" : b.name })),
        customFields: org.customFields
          .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
          .map((c) => ({
            f: c.name,
            req: c.requirement as Custom["req"],
            dataType: (["text", "number", "date", "picklist"].includes(c.dataType) ? c.dataType : "text") as Custom["dataType"],
            options: parseOptions(c.optionsJson),
            source: c.source === "AI-proposed" ? "AI-proposed" : "Custom",
          })),
        setupComplete: org.setupComplete,
        hasLogo: !!org.logoPath,
        focusGroups: parseSettings(org.settingsJson).cycleDesign.focusGroups,
        otherAssessments: parseSettings(org.settingsJson).cycleDesign.otherAssessments,
      }
    : null;

  // Cycle design (focus groups / other assessments) is an organisation-owner decision.
  return <SetupWizard initial={initial} canDecideFlow={isFullAccess(user.role)} />;
}

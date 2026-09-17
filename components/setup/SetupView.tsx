import { prisma } from "@/lib/db/prisma";
import { SetupWizard, type SetupInitial } from "@/components/setup/SetupWizard";

function toDateInput(d: Date | null): string {
  return d ? d.toISOString().slice(0, 10) : "";
}

// Server component: load the current org (if any) and hand initial values to the wizard.
export async function SetupView() {
  const org = await prisma.organisation.findFirst({
    orderBy: { createdAt: "desc" },
    include: { jobLevelBands: { orderBy: { rank: "asc" } }, customFields: true },
  });

  const initial: SetupInitial | null = org
    ? {
        name: org.name,
        industry: org.industry || org.sector || "Specialty Chemicals",
        hierarchyShape: org.hierarchyShape || "Hybrid",
        operatingModel: org.operatingModel || org.structureType || "Multi-site",
        sizeBand: org.sizeBand || "",
        headcount: org.headcount,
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
        customFields: org.customFields.map((c) => ({ f: c.name, req: c.requirement as SetupInitial["customFields"][number]["req"] })),
        setupComplete: org.setupComplete,
      }
    : null;

  return <SetupWizard initial={initial} />;
}

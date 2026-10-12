import { prisma } from "@/lib/db/prisma";
import { getActiveOrg } from "@/lib/org";
import { requireUser } from "@/lib/auth/session";
import { can } from "@/lib/auth/rbac";
import { modeConfigured } from "@/lib/ai/provider";
import { stepControl } from "@/lib/ai/governance";
import { computeTnaReport } from "@/lib/analysis/tna";
import { PageHeader } from "@/components/PageHeader";
import { TnaClient, type TnaClientData } from "@/components/tna/TnaClient";
import type { TnaNarrative } from "@/lib/ai/tna-narrative";

export async function TnaView() {
  const user = await requireUser();
  const org = await getActiveOrg();
  if (!org) return <><PageHeader title="TNA Report" subtitle="Needs ranked by the importance of the skills gap." /><div className="emptybox">No cycle.</div></>;

  const data = await computeTnaReport(org.id);
  if (data.ranked.length === 0 && data.nonTraining.length === 0) {
    return <><PageHeader title="TNA Report" subtitle="Needs ranked purely by the importance of the skills gap." /><div className="emptybox"><div style={{ fontWeight: 600, color: "var(--ink)" }}>Not enough data yet</div><div>The TNA ranks needs from the gap analysis — complete the survey first.</div></div></>;
  }

  // AI governance (BRD §10.4): the narrative is the "Report narrative" step — honour the mode + control.
  const { mode, control } = await stepControl("Report narrative");
  const report = await prisma.tnaReport.findUnique({ where: { organisationId: org.id } });
  const narrative: TnaNarrative | null = report?.narrativeJson ? JSON.parse(report.narrativeJson) : null;

  const client: TnaClientData = {
    orgName: org.name,
    cycle: org.cycleName ?? "",
    frameworkVersion: org.frameworkVersion,
    report: data,
    narrative,
    status: (report?.status as "draft" | "locked") ?? "draft",
    approvedByName: report?.approvedByName ?? null,
    approvedAt: report?.approvedAt ? report.approvedAt.toISOString().slice(0, 10) : null,
    aiConfigured: modeConfigured(mode),
    aiManual: control === "Manual",
    canGenerate: can(user.role, "tna.run", "F"),
    canLock: can(user.role, "tna.approve", "A"),
  };
  return <TnaClient data={client} />;
}

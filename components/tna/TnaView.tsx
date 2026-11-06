import { getActiveOrg } from "@/lib/org";
import { requireUser } from "@/lib/auth/session";
import { can } from "@/lib/auth/rbac";
import { modeConfigured } from "@/lib/ai/provider";
import { stepControl } from "@/lib/ai/governance";
import { computeReportModel } from "@/lib/analysis/report";
import { PageHeader } from "@/components/PageHeader";
import { TnaClient, type TnaClientData } from "@/components/tna/TnaClient";
import { isHrAuthority } from "@/lib/auth/rbac";

export async function TnaView() {
  const user = await requireUser();
  const org = await getActiveOrg();
  if (!org) return <><PageHeader title="TNA Report" subtitle="Needs ranked by the importance of the skills gap." /><div className="emptybox">No cycle.</div></>;

  const model = await computeReportModel(org.id);
  if (model.headline.assessed === 0 && model.nonTraining.length === 0) {
    return <><PageHeader title="TNA Report" subtitle="Needs ranked purely by the importance of the skills gap." /><div className="emptybox"><div style={{ fontWeight: 600, color: "var(--ink)" }}>Not enough data yet</div><div>The TNA ranks needs from the gap analysis — complete the survey first.</div></div></>;
  }

  // AI governance (BRD §10.4): the narrative is the "Report narrative" step — honour the mode + control.
  const { mode, control } = await stepControl("Report narrative");
  const client: TnaClientData = {
    model,
    cycle: org.cycleName ?? "",
    aiConfigured: modeConfigured(mode),
    aiManual: control === "Manual",
    canGenerate: can(user.role, "tna.run", "F"),
    canEdit: can(user.role, "tna.run", "E"),
    isHrHead: isHrAuthority(user.role),
  };
  return <TnaClient data={client} />;
}

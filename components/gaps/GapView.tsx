import { getActiveOrg } from "@/lib/org";
import { requireUser } from "@/lib/auth/session";
import { can } from "@/lib/auth/rbac";
import { PageHeader } from "@/components/PageHeader";
import { GapClient } from "@/components/gaps/GapClient";
import { buildGapData } from "@/components/gaps/data";
import { getT } from "@/lib/i18n/server";

// Gap Analysis (BRD §6.8). Figures are computed for the viewer's data scope on the active anchor.
export async function GapView() {
  const t = await getT();
  const org = await getActiveOrg();
  if (!org) return <><PageHeader title={t("Gap Analysis")} subtitle={t("Skill, competency and perception gaps.")} /><div className="emptybox">{t("No cycle.")}</div></>;
  const user = await requireUser();
  if (!can(user.role, "gaps.view", "V")) return <><PageHeader title={t("Gap Analysis")} subtitle={t("Skill, competency and perception gaps.")} /><div className="emptybox">{t("Your role does not have access to gap analysis.")}</div></>;

  const data = await buildGapData(org.id, user);
  if (data.records.length === 0) {
    return <><PageHeader title={t("Gap Analysis")} subtitle={t("Skill, competency and perception gaps across roles and the hierarchy.")} /><div className="emptybox"><div style={{ fontWeight: 600, color: "var(--ink)" }}>{t("No gap data yet")}</div><div>{t("Gaps are computed once the survey has submitted self and manager ratings.")}</div></div></>;
  }
  return <GapClient data={data} />;
}

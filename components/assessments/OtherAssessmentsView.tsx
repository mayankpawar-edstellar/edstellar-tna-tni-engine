import { requireUser } from "@/lib/auth/session";
import { can } from "@/lib/auth/rbac";
import { getActiveOrg } from "@/lib/org";
import { getOrgSettings } from "@/lib/settings";
import { PageHeader } from "@/components/PageHeader";
import { OtherAssessmentsClient } from "@/components/assessments/OtherAssessmentsClient";
import { getT } from "@/lib/i18n/server";

// Other Assessments (optional stage, switched on in Organisation Setup → Cycle design): MBTI, DiSC,
// Edstellar assessment services and custom instruments, planned and tracked for this cycle.
export async function OtherAssessmentsView() {
  const user = await requireUser();
  const org = await getActiveOrg();
  const t = await getT();
  const title = t("Other Assessments");
  const subtitle = t("Assessments outside the skills survey, planned and tracked for this cycle. They add context to the analysis and don't change the gap ranking.");
  if (!org) return <><PageHeader title={title} subtitle={subtitle} /><div className="emptybox">{t("Set up the organisation first.")}</div></>;
  const settings = await getOrgSettings(org.id);
  return (
    <>
      <PageHeader title={title} subtitle={subtitle} />
      <OtherAssessmentsClient
        initial={settings.otherAssessments}
        canEdit={can(user.role, "survey.configure", "E")}
        canRequest={can(user.role, "services.request", "F")}
        defaultContact={org.primaryContact ?? ""}
      />
    </>
  );
}

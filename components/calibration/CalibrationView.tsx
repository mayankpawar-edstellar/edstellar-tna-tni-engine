import { requireUser } from "@/lib/auth/session";
import { getActiveOrg } from "@/lib/org";
import { can } from "@/lib/auth/rbac";
import { calibrationQueue } from "@/lib/analysis/calibration";
import { CalibrationClient } from "./CalibrationClient";
import { PageHeader } from "@/components/PageHeader";
import { getT } from "@/lib/i18n/server";

/** Department Head rating-calibration queue (BRD §6.4b). Loads the full department set;
 *  the client toggles exceptions/all and filters by employee. */
export async function CalibrationView({ subject }: { subject?: string }) {
  const user = await requireUser();
  const t = await getT();
  if (!can(user.role, "rating.calibrate", "E")) {
    return <><PageHeader title={t("Rating calibration")} subtitle={t("Department Head or admin only.")} /><div className="emptybox">{t("You don't have calibration authority.")}</div></>;
  }
  const org = await getActiveOrg();
  if (!org) return <><PageHeader title={t("Rating calibration")} subtitle={t("Review your managers' ratings.")} /><div className="emptybox">{t("No cycle.")}</div></>;
  const queue = await calibrationQueue(user, org.id, { all: true });
  return <CalibrationClient queue={queue} subjectFilter={subject ?? null} />;
}

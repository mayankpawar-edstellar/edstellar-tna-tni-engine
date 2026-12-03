import { prisma } from "@/lib/db/prisma";
import { getActiveOrg } from "@/lib/org";
import { requireUser } from "@/lib/auth/session";
import { can } from "@/lib/auth/rbac";
import { getOrgSettings } from "@/lib/settings";
import { getProgrammes, consolidateRequests, requestSummary, netNewNeeds, tniSummary } from "@/lib/analysis/tni";
import { computeNonTraining, nonTrainingSummary } from "@/lib/analysis/tna";
import { PageHeader } from "@/components/PageHeader";
import { TniClient, type TniData } from "@/components/tni/TniClient";
import { getT } from "@/lib/i18n/server";

export async function TniView() {
  const user = await requireUser();
  const t = await getT();
  const org = await getActiveOrg();
  if (!org) return <><PageHeader title={t("TNI & Programmes")} subtitle={t("Deduplicated programme demand.")} /><div className="emptybox">{t("No cycle.")}</div></>;

  const settings = await getOrgSettings(org.id);
  const [programmes, requests, nonTraining, netNew, orgRow] = await Promise.all([
    getProgrammes(org.id),
    consolidateRequests(org.id, settings.reqThreshold),
    computeNonTraining(org.id),
    netNewNeeds(org.id),
    prisma.organisation.findUnique({ where: { id: org.id }, select: { tniSentToRoadmapAt: true } }),
  ]);

  const data: TniData = {
    programmes, requests: requests.map(({ requesterIds: _ids, ...r }) => r), nonTraining, netNew,
    summary: tniSummary(programmes, netNew.length),
    requestSummary: requestSummary(requests),
    nonTrainingSummary: nonTrainingSummary(nonTraining),
    reqThreshold: settings.reqThreshold,
    canGenerate: can(user.role, "tni.generate", "F"),
    canDecide: can(user.role, "tni.generate", "A"),
    canSetThreshold: can(user.role, "org.setup", "F"),
    sentToRoadmapAt: orgRow?.tniSentToRoadmapAt?.toISOString() ?? null,
  };
  return <TniClient data={data} />;
}

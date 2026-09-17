import { getActiveOrg } from "@/lib/org";
import { requireUser } from "@/lib/auth/session";
import { can } from "@/lib/auth/rbac";
import { getProgrammes, consolidateRequests, REQ_THRESHOLD } from "@/lib/analysis/tni";
import { computeNonTraining } from "@/lib/analysis/tna";
import { PageHeader } from "@/components/PageHeader";
import { TniClient, type TniData } from "@/components/tni/TniClient";

export async function TniView() {
  const user = await requireUser();
  const org = await getActiveOrg();
  if (!org) return <><PageHeader title="TNI & Programmes" subtitle="Deduplicated programme demand." /><div className="emptybox">No cycle.</div></>;

  const [programmes, requests, nonTraining] = await Promise.all([
    getProgrammes(org.id),
    consolidateRequests(org.id),
    computeNonTraining(org.id),
  ]);

  const data: TniData = {
    programmes, requests, nonTraining, reqThreshold: REQ_THRESHOLD,
    canGenerate: can(user.role, "tni.generate", "F"),
  };
  return <TniClient data={data} />;
}

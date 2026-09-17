import { prisma } from "@/lib/db/prisma";
import { getActiveOrg } from "@/lib/org";
import { PageHeader } from "@/components/PageHeader";
import { ActivityClient, type ActivityRow } from "@/components/activity/ActivityClient";

export async function ActivityView() {
  const org = await getActiveOrg();
  const logs = await prisma.activityLog.findMany({ orderBy: { createdAt: "desc" }, take: 200 });
  const rows: ActivityRow[] = logs.map((l) => ({
    id: l.id, when: l.createdAt.toISOString(), actor: l.actorName, category: l.category, action: l.action,
  }));
  void org;
  return (
    <>
      <PageHeader title="Activity Log" subtitle="An immutable audit feed of key actions across the cycle — who did what, and when. Exportable for review." />
      <ActivityClient rows={rows} />
    </>
  );
}

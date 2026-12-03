import { prisma } from "@/lib/db/prisma";
import { requireUser } from "@/lib/auth/session";
import { can } from "@/lib/auth/rbac";
import { ACTIVITY_AREAS } from "@/lib/rules";
import { PageHeader } from "@/components/PageHeader";
import { ActivityClient } from "@/components/activity/ActivityClient";
import { getT } from "@/lib/i18n/server";

// Activity Log (BRD v2.1 §10.3). The feed itself is filtered + paginated server-side via
// /api/activity; this loader supplies the fixed area list and the people who appear in the log.
export async function ActivityView() {
  const user = await requireUser();
  const t = await getT();
  const people = await prisma.activityLog.findMany({ distinct: ["actorName"], select: { actorName: true }, orderBy: { actorName: "asc" } });
  return (
    <>
      <PageHeader title={t("Activity Log")} subtitle={t("An immutable audit feed of key actions across the cycle — who did what, in which role, and when. Exportable for review.")} />
      <ActivityClient
        areas={[...ACTIVITY_AREAS]}
        people={people.map((p) => p.actorName)}
        canExport={can(user.role, "activity.view", "V")}
      />
    </>
  );
}

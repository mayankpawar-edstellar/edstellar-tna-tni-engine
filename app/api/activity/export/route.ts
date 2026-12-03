import { prisma } from "@/lib/db/prisma";
import { requireApiUser, handle } from "@/lib/api";
import { assertCan } from "@/lib/auth/scope";
import { ROLE_META, isRole } from "@/lib/constants";
import { toCsv, type Cell } from "@/lib/export";
import { activityWhere, readFilters } from "@/components/activity/query";
import { formatChange, formatRecord } from "@/components/activity/format";
import { getT } from "@/lib/i18n/server";

// Activity Log CSV export (BRD v2.1 §10.3): Programme Admin and HR Head (activity.view); contains
// ONLY the rows matching the same area / person / date filters as the screen, newest first.
export async function GET(req: Request) {
  const t = await getT();
  return handle(async () => {
    const user = await requireApiUser();
    assertCan(user, "activity.view", "V");
    const f = readFilters(new URL(req.url).searchParams);
    const logs = await prisma.activityLog.findMany({ where: activityWhere(f), orderBy: [{ createdAt: "desc" }, { id: "desc" }] });
    const rows: Cell[][] = [[t("When"), t("Person"), t("Role"), t("Area"), t("Action"), t("Record"), t("From → to"), t("Reason")]];
    for (const l of logs) {
      rows.push([
        l.createdAt.toISOString(),
        l.actorName,
        l.actorRole && isRole(l.actorRole) ? t(ROLE_META[l.actorRole].label) : l.actorRole ?? (l.actorId ? "" : t("System")),
        t(l.category),
        l.action,
        formatRecord(l.entityType),
        formatChange(l.beforeJson, l.afterJson),
        l.reason ?? "",
      ]);
    }
    const stamp = new Date().toISOString().slice(0, 10);
    return new Response("﻿" + toCsv(rows), {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="activity-log-${stamp}.csv"`,
        "Cache-Control": "no-store",
      },
    });
  });
}

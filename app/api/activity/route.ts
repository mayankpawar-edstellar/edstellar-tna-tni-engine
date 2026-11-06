import { NextResponse } from "next/server";
import { prisma } from "@/lib/db/prisma";
import { requireApiUser, handle } from "@/lib/api";
import { assertCan } from "@/lib/auth/scope";
import { ROLE_META, isRole } from "@/lib/constants";
import { activityWhere, readFilters } from "@/components/activity/query";
import { formatChange, formatRecord } from "@/components/activity/format";

// Activity Log feed (BRD v2.1 §10.3): one row per event, newest first, filtered server-side by
// area, person and date range, paginated, with the total matching count. Programme Admin / HR Head.
export async function GET(req: Request) {
  return handle(async () => {
    const user = await requireApiUser();
    assertCan(user, "activity.view", "V");
    const sp = new URL(req.url).searchParams;
    const where = activityWhere(readFilters(sp));
    const pageSize = Math.min(200, Math.max(10, Number(sp.get("pageSize")) || 50));
    const page = Math.max(1, Number(sp.get("page")) || 1);
    const [total, rows] = await Promise.all([
      prisma.activityLog.count({ where }),
      prisma.activityLog.findMany({ where, orderBy: [{ createdAt: "desc" }, { id: "desc" }], skip: (page - 1) * pageSize, take: pageSize }),
    ]);
    return NextResponse.json({
      total, page, pageSize, pages: Math.max(1, Math.ceil(total / pageSize)),
      rows: rows.map((l) => ({
        id: l.id,
        when: l.createdAt.toISOString(),
        actor: l.actorName,
        role: l.actorRole && isRole(l.actorRole) ? ROLE_META[l.actorRole].label : l.actorRole ?? (l.actorId ? "" : "System"),
        area: l.category,
        action: l.action,
        record: formatRecord(l.entityType),
        change: formatChange(l.beforeJson, l.afterJson),
        reason: l.reason ?? "",
      })),
    });
  });
}

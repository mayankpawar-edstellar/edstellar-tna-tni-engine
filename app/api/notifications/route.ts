import { NextResponse } from "next/server";
import { prisma } from "@/lib/db/prisma";
import { requireApiUser, handle } from "@/lib/api";
import { resolveNotificationHref } from "@/lib/notify/links";

// Notification centre (BRD v2.1 §11 / §9.1): the signed-in user's OWN in-app notifications,
// newest first, with the unread count. Each item's link is resolved to the equivalent screen in
// the user's own portal (or their portal home) so the bell never deep-links outside scope.
export async function GET(req: Request) {
  return handle(async () => {
    const user = await requireApiUser();
    const take = Math.min(100, Math.max(1, Number(new URL(req.url).searchParams.get("limit")) || 30));
    const where = { recipientId: user.id, channel: "inapp" };
    const [items, unread, total] = await Promise.all([
      prisma.notification.findMany({ where, orderBy: { createdAt: "desc" }, take, select: { id: true, event: true, title: true, body: true, link: true, readAt: true, createdAt: true } }),
      prisma.notification.count({ where: { ...where, readAt: null } }),
      prisma.notification.count({ where }),
    ]);
    return NextResponse.json({
      unread,
      total,
      items: items.map((n) => ({
        id: n.id, event: n.event, title: n.title, body: n.body ?? "",
        href: resolveNotificationHref(n.link, user.role),
        read: !!n.readAt, at: n.createdAt.toISOString(),
      })),
    });
  });
}

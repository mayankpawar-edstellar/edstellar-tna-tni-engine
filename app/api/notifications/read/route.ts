import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db/prisma";
import { requireApiUser, handle } from "@/lib/api";
import { getT } from "@/lib/i18n/server";

// Mark notifications read — one ({ id }), several ({ ids }) or all ({ all: true }).
// Only ever touches the signed-in user's own notifications.
const schema = z.object({ id: z.string().optional(), ids: z.array(z.string()).max(500).optional(), all: z.boolean().optional() });

export async function POST(req: Request) {
  const t = await getT();
  return handle(async () => {
    const user = await requireApiUser();
    const d = schema.parse(await req.json().catch(() => ({})));
    const ids = [...(d.ids ?? []), ...(d.id ? [d.id] : [])];
    if (!d.all && ids.length === 0) return NextResponse.json({ error: t("Nothing to mark read.") }, { status: 400 });
    const res = await prisma.notification.updateMany({
      where: { recipientId: user.id, readAt: null, ...(d.all ? {} : { id: { in: ids } }) },
      data: { readAt: new Date() },
    });
    const unread = await prisma.notification.count({ where: { recipientId: user.id, channel: "inapp", readAt: null } });
    return NextResponse.json({ ok: true, marked: res.count, unread });
  });
}

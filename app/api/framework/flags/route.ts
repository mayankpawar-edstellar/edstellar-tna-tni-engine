import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db/prisma";
import { requireApiUser, handle } from "@/lib/api";
import { assertCan } from "@/lib/auth/scope";
import { logActivity } from "@/lib/activity";

// Resolve a flag-queue item (BRD §6.3): add / map to existing / set level / confirm skill-vs-competency.
const schema = z.object({ flagId: z.string(), resolution: z.string().min(1) });

export async function POST(req: Request) {
  return handle(async () => {
    const user = await requireApiUser();
    assertCan(user, "framework.edit", "E");
    const parsed = schema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: "Invalid request" }, { status: 400 });

    const flag = await prisma.flagQueueItem.update({
      where: { id: parsed.data.flagId },
      data: { status: "resolved", resolution: parsed.data.resolution },
    });
    await logActivity({ actor: user, category: "Framework", action: `Resolved flag: ${flag.item} → ${parsed.data.resolution}`, entityType: "FlagQueueItem", entityId: flag.id });
    return NextResponse.json({ ok: true });
  });
}

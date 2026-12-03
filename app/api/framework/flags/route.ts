import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db/prisma";
import { requireApiUser, handle } from "@/lib/api";
import { assertCan } from "@/lib/auth/scope";
import { getActiveOrg } from "@/lib/org";
import { logActivity } from "@/lib/activity";
import { applyFlagResolution, FlagError } from "@/lib/framework/flags";
import { FLAG_KIND_LABEL } from "@/lib/framework/tables";
import { getT } from "@/lib/i18n/server";

// Resolve a flag-queue item (BRD v2.1 §6.3). The resolution is applied to the Draft spine (add as
// new / map / ignore · merge / keep separate · set L1–L4 · keep as skill / fold into competency ·
// add definition), recorded with who and when ("Resolved this session") and logged.
const schema = z.object({ flagId: z.string(), resolution: z.string().min(1), targetSkillId: z.string().optional(), value: z.string().optional() });

export async function POST(req: Request) {
  const t = await getT();
  return handle(async () => {
    const user = await requireApiUser();
    assertCan(user, "framework.edit", "E");
    const org = await getActiveOrg();
    if (!org) return NextResponse.json({ error: t("Complete organisation setup first.") }, { status: 400 });
    const parsed = schema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: t("Invalid request") }, { status: 400 });
    const current = await prisma.frameworkVersion.findFirst({ where: { organisationId: org.id, current: true } });
    if (current?.status === "locked") return NextResponse.json({ error: t("The framework is locked. Flags are resolved in Draft.") }, { status: 409 });

    try {
      const { decision, flag } = await applyFlagResolution(parsed.data.flagId, org.id, { ...parsed.data, actorName: user.name });
      await logActivity({
        actor: user, category: "Framework",
        action: `Resolved flag (${FLAG_KIND_LABEL[flag.kind] || flag.kind}): ${flag.item} → ${decision}`,
        entityType: "FlagQueueItem", entityId: flag.id, before: { status: "open" }, after: { status: "resolved", resolution: decision },
      });
      return NextResponse.json({ ok: true, decision });
    } catch (e) {
      if (e instanceof FlagError) return NextResponse.json({ error: t(e.message) }, { status: 400 });
      throw e;
    }
  });
}

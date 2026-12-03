import { NextResponse } from "next/server";
import { requireApiUser, handle } from "@/lib/api";
import { assertFullPlan } from "@/lib/plan";
import { assertCan } from "@/lib/auth/scope";
import { getActiveOrg } from "@/lib/org";
import { buildGapData } from "@/components/gaps/data";
import type { GapAnchor } from "@/lib/rules";
import { getT } from "@/lib/i18n/server";

const ANCHORS: GapAnchor[] = ["manager", "average", "lower"];

// Gap Analysis payload for the viewer's scope (BRD §6.8). `?anchor=` previews the figures on another
// anchor (reopening a saved view) without changing the organisation's setting.
export async function GET(req: Request) {
  const t = await getT();
  return handle(async () => {
    const user = await requireApiUser();
    await assertFullPlan(); // Free trial stops after Consolidation
    assertCan(user, "gaps.view", "V");
    const org = await getActiveOrg();
    if (!org) return NextResponse.json({ error: t("No cycle.") }, { status: 400 });
    const a = new URL(req.url).searchParams.get("anchor");
    const anchor = a && (ANCHORS as string[]).includes(a) ? (a as GapAnchor) : undefined;
    return NextResponse.json({ data: await buildGapData(org.id, user, { anchor }) });
  });
}

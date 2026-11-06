import { NextResponse } from "next/server";
import { requireApiUser, handle } from "@/lib/api";
import { assertCan } from "@/lib/auth/scope";
import { getActiveOrg } from "@/lib/org";
import { buildGapData } from "@/components/gaps/data";
import type { GapAnchor } from "@/lib/rules";

const ANCHORS: GapAnchor[] = ["manager", "average", "lower"];

// Gap Analysis payload for the viewer's scope (BRD §6.8). `?anchor=` previews the figures on another
// anchor (reopening a saved view) without changing the organisation's setting.
export async function GET(req: Request) {
  return handle(async () => {
    const user = await requireApiUser();
    assertCan(user, "gaps.view", "V");
    const org = await getActiveOrg();
    if (!org) return NextResponse.json({ error: "No cycle." }, { status: 400 });
    const a = new URL(req.url).searchParams.get("anchor");
    const anchor = a && (ANCHORS as string[]).includes(a) ? (a as GapAnchor) : undefined;
    return NextResponse.json({ data: await buildGapData(org.id, user, { anchor }) });
  });
}

import { NextResponse } from "next/server";
import { z } from "zod";
import { requireApiUser, handle } from "@/lib/api";
import { assertCan } from "@/lib/auth/scope";
import { getActiveOrg } from "@/lib/org";
import { getOrgSettings, updateOrgSettings } from "@/lib/settings";
import { DEFAULT_SETTINGS, type OrgSettings } from "@/lib/rules";
import { getT } from "@/lib/i18n/server";

// Cycle-level configurable rules (BRD v2.1): anchor, thresholds, defaults. GET for any signed-in user
// (screens need the active anchor/thresholds); PATCH is Programme Admin only and audited per key.
export async function GET() {
  return handle(async () => {
    await requireApiUser();
    const org = await getActiveOrg();
    return NextResponse.json({ settings: org ? await getOrgSettings(org.id) : DEFAULT_SETTINGS });
  });
}

// cycleDesign and otherAssessments have their own guarded routes (owner-only, TNA-lock check): never via this PATCH.
const GUARDED = new Set(["cycleDesign", "otherAssessments"]);
const KEYS = (Object.keys(DEFAULT_SETTINGS) as (keyof OrgSettings)[]).filter((k) => !GUARDED.has(k));
const schema = z.object({
  gapAnchor: z.enum(["manager", "average", "lower"]).optional(),
  managerRatingVisible: z.boolean().optional(),
  employeeIdpStatus: z.enum(["readonly", "propose"]).optional(),
}).catchall(z.unknown());

export async function PATCH(req: Request) {
  const t = await getT();
  return handle(async () => {
    const user = await requireApiUser();
    assertCan(user, "org.setup", "F");
    const org = await getActiveOrg();
    if (!org) return NextResponse.json({ error: t("Complete organisation setup first.") }, { status: 400 });
    const parsed = schema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: t("Invalid settings") }, { status: 400 });
    const patch: Partial<OrgSettings> = {};
    for (const [k, v] of Object.entries(parsed.data)) if ((KEYS as string[]).includes(k)) (patch as Record<string, unknown>)[k] = v;
    if (!Object.keys(patch).length) return NextResponse.json({ error: t("No known settings in request") }, { status: 400 });
    return NextResponse.json({ settings: await updateOrgSettings(org.id, patch, user) });
  });
}

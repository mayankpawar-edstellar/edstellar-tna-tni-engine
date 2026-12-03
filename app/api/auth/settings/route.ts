import { NextResponse } from "next/server";
import { z } from "zod";
import { requireApiUser, handle } from "@/lib/api";
import { assertCan } from "@/lib/auth/scope";
import { getActiveOrg } from "@/lib/org";
import { getSignInSettings, updateSignInSettings, DEFAULT_SIGNIN } from "@/lib/auth/signin";
import { getT } from "@/lib/i18n/server";

// Organisation-wide sign-in settings (BRD §11.6, v2.1). Read: user managers; write: Programme Admin.
// MFA for Programme Admin / HR Head is mandatory and not part of the writable schema.
export async function GET() {
  return handle(async () => {
    const user = await requireApiUser();
    assertCan(user, "users.manage", "V");
    const org = await getActiveOrg();
    return NextResponse.json({ signIn: org ? await getSignInSettings(org.id) : DEFAULT_SIGNIN });
  });
}

const schema = z.object({
  ssoEnabled: z.boolean().optional(),
  mfaOthers: z.enum(["optional", "required"]).optional(),
  mfaAdmin: z.literal(true).optional(), // anything else is rejected: cannot be switched off
}).strict();

export async function PATCH(req: Request) {
  const t = await getT();
  return handle(async () => {
    const user = await requireApiUser();
    assertCan(user, "users.manage", "F");
    const org = await getActiveOrg();
    if (!org) return NextResponse.json({ error: t("Complete organisation setup first.") }, { status: 400 });
    const parsed = schema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: t("Invalid sign-in settings. MFA for Programme Admin and HR Head cannot be switched off.") }, { status: 400 });
    return NextResponse.json({ signIn: await updateSignInSettings(org.id, parsed.data, user) });
  });
}

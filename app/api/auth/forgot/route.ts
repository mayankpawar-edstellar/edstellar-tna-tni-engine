import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma, platformDb, withTenant } from "@/lib/db/prisma";
import { findTenantsForEmail } from "@/lib/platform/directory";
import { issueReset, issueStaffReset, issueInvite } from "@/lib/auth/invites";
import { allow, clientIp } from "@/lib/ratelimit";

// Forgot password: always answers the same way (no account enumeration). Active users get a reset
// link; users who never activated get a fresh invitation link instead.
const schema = z.object({ email: z.string().email() });
const OK = () => NextResponse.json({ ok: true, message: "If that email has an account, a link to reset the password is on its way." });

export async function POST(req: Request) {
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Enter a valid email." }, { status: 400 });
  const email = parsed.data.email.trim().toLowerCase();
  if (!allow(`forgot:${await clientIp()}`, 10, 15 * 60_000) || !allow(`forgot:${email}`, 3, 15 * 60_000)) return OK();
  try {
    const staff = await platformDb().platformUser.findUnique({ where: { email } });
    if (staff) {
      if (staff.active) await issueStaffReset(staff.id);
      return OK();
    }
    for (const tenantId of await findTenantsForEmail(email)) {
      await withTenant(tenantId, async () => {
        const u = await prisma.user.findUnique({ where: { email } });
        if (!u || u.isPlatformStaff) return;
        if (u.status === "Active") await issueReset(u.id);
        else if (u.status === "Invited") await issueInvite(u.id);
      });
    }
  } catch (err) {
    console.error("[auth/forgot]", err);
  }
  return OK();
}

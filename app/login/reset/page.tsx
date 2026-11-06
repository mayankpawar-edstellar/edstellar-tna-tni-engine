import { prisma, platformDb, withTenant, tenantInfo } from "@/lib/db/prisma";
import { InviteForm } from "@/components/LoginForm";
import { AuthCard } from "@/components/AuthCard";

// Password reset landing: /login/reset?t=<organisation | platform>&token=…
export default async function ResetPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
  const token = one(sp.token), t = one(sp.t);
  let who: { name: string; email: string; resetExpires: Date | null } | null = null;
  if (token && t === "platform") {
    who = await platformDb().platformUser.findUnique({ where: { resetToken: token }, select: { name: true, email: true, resetExpires: true } });
  } else if (token && t && (await tenantInfo(t))) {
    who = await withTenant(t, () => prisma.user.findUnique({ where: { resetToken: token }, select: { name: true, email: true, resetExpires: true } }));
  }
  const valid = !!who && !!who.resetExpires && who.resetExpires > new Date();
  return (
    <AuthCard>
      {valid ? (
        <>
          <p className="login-lead">Hi {who!.name}, choose a new password for {who!.email}.</p>
          <InviteForm token={token} t={t} endpoint="/api/auth/reset" cta="Save password & sign in" />
        </>
      ) : (
        <>
          <p className="login-lead">This link is invalid, has already been used or has expired.</p>
          <a className="btn" href="/login/forgot" style={{ display: "block", textAlign: "center", padding: "11px 15px" }}>Request a new link</a>
        </>
      )}
    </AuthCard>
  );
}

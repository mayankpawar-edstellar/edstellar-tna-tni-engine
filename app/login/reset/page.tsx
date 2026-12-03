import { prisma, platformDb, withTenant, tenantInfo } from "@/lib/db/prisma";
import { InviteForm } from "@/components/LoginForm";
import { AuthCard } from "@/components/AuthCard";
import { getT } from "@/lib/i18n/server";

// Password reset landing: /login/reset?t=<organisation | platform>&token=…
export default async function ResetPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
  const token = one(sp.token), tenantSlug = one(sp.t);
  let who: { name: string; email: string; resetExpires: Date | null } | null = null;
  if (token && tenantSlug === "platform") {
    who = await platformDb().platformUser.findUnique({ where: { resetToken: token }, select: { name: true, email: true, resetExpires: true } });
  } else if (token && tenantSlug && (await tenantInfo(tenantSlug))) {
    who = await withTenant(tenantSlug, () => prisma.user.findUnique({ where: { resetToken: token }, select: { name: true, email: true, resetExpires: true } }));
  }
  const t = await getT();
  const valid = !!who && !!who.resetExpires && who.resetExpires > new Date();
  return (
    <AuthCard>
      {valid ? (
        <>
          <p className="login-lead">{t("Hi {name}, choose a new password for {email}.", { name: who!.name, email: who!.email })}</p>
          <InviteForm token={token} t={tenantSlug} endpoint="/api/auth/reset" cta={t("Save password & sign in")} />
        </>
      ) : (
        <>
          <p className="login-lead">{t("This link is invalid, has already been used or has expired.")}</p>
          <a className="btn" href="/login/forgot" style={{ display: "block", textAlign: "center", padding: "11px 15px" }}>{t("Request a new link")}</a>
        </>
      )}
    </AuthCard>
  );
}

import { prisma, withTenant, tenantInfo } from "@/lib/db/prisma";
import { InviteForm } from "@/components/LoginForm";
import { AuthCard } from "@/components/AuthCard";
import { getT } from "@/lib/i18n/server";

// Sign-in link landing (BRD §11, v2.1): /login/invite?t=<organisation>&token=… — the invitee sets
// a password and their account is activated. Expired / used links explain what to do instead.
export default async function InvitePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
  const token = one(sp.token), tenantSlug = one(sp.t);
  const tenant = tenantSlug ? await tenantInfo(tenantSlug) : null;
  const user = token && tenant
    ? await withTenant(tenantSlug, () => prisma.user.findUnique({ where: { inviteToken: token }, select: { name: true, email: true, status: true, inviteExpires: true } }))
    : null;
  const t = await getT();
  const valid = !!user && user.status === "Invited" && !!user.inviteExpires && user.inviteExpires > new Date();

  return (
    <AuthCard foot={t("Sign-in links expire after 7 days")}>
      {valid ? (
        <>
          <p className="login-lead">{(() => { const [a, b = ""] = t("Welcome to {org}, {name}. Set a password to activate your account ({email}).", { name: user!.name, email: user!.email }).split("{org}"); return <>{a}<b>{tenant!.name}</b>{b}</>; })()}</p>
          <InviteForm token={token} t={tenantSlug} />
        </>
      ) : (
        <>
          <p className="login-lead">{t("This sign-in link is invalid, has already been used or has expired. Ask your administrator to send a new one, or use “Forgot password” on the sign-in page.")}</p>
          <a className="btn" href="/login" style={{ display: "block", textAlign: "center", padding: "11px 15px" }}>{t("Go to sign in")}</a>
        </>
      )}
    </AuthCard>
  );
}

import { prisma, withTenant, tenantInfo } from "@/lib/db/prisma";
import { InviteForm } from "@/components/LoginForm";
import { AuthCard } from "@/components/AuthCard";

// Sign-in link landing (BRD §11, v2.1): /login/invite?t=<organisation>&token=… — the invitee sets
// a password and their account is activated. Expired / used links explain what to do instead.
export default async function InvitePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
  const token = one(sp.token), t = one(sp.t);
  const tenant = t ? await tenantInfo(t) : null;
  const user = token && tenant
    ? await withTenant(t, () => prisma.user.findUnique({ where: { inviteToken: token }, select: { name: true, email: true, status: true, inviteExpires: true } }))
    : null;
  const valid = !!user && user.status === "Invited" && !!user.inviteExpires && user.inviteExpires > new Date();

  return (
    <AuthCard foot="Sign-in links expire after 7 days">
      {valid ? (
        <>
          <p className="login-lead">Welcome to <b>{tenant!.name}</b>, {user!.name}. Set a password to activate your account ({user!.email}).</p>
          <InviteForm token={token} t={t} />
        </>
      ) : (
        <>
          <p className="login-lead">This sign-in link is invalid, has already been used or has expired. Ask your administrator to send a new one, or use “Forgot password” on the sign-in page.</p>
          <a className="btn" href="/login" style={{ display: "block", textAlign: "center", padding: "11px 15px" }}>Go to sign in</a>
        </>
      )}
    </AuthCard>
  );
}

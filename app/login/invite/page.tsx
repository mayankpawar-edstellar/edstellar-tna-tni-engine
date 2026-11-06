import { prisma } from "@/lib/db/prisma";
import { InviteForm } from "@/components/LoginForm";

// Sign-in link landing (BRD §11, v2.1): /login/invite?token=… — the invitee sets a password and
// their account is activated. Expired / used links explain what to do instead.
export default async function InvitePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const token = (Array.isArray(sp.token) ? sp.token[0] : sp.token) ?? "";
  const user = token
    ? await prisma.user.findUnique({ where: { inviteToken: token }, select: { name: true, email: true, status: true, inviteExpires: true } })
    : null;
  const valid = !!user && user.status === "Invited" && !!user.inviteExpires && user.inviteExpires > new Date();

  return (
    <div className="login-wrap">
      <div className="login-card">
        <div className="login-brand">
          <div className="mark serif">E</div>
          <div>
            <div className="serif login-title">Edstellar</div>
            <div className="login-sub">TNA / TNI Engine</div>
          </div>
        </div>
        {valid ? (
          <>
            <p className="login-lead">Welcome, {user!.name}. Set a password to activate your account ({user!.email}).</p>
            <InviteForm token={token} />
          </>
        ) : (
          <>
            <p className="login-lead">This sign-in link is invalid, has already been used or has expired. Ask your Programme Admin to send a new one.</p>
            <a className="btn" href="/login" style={{ display: "block", textAlign: "center", padding: "11px 15px" }}>Go to sign in</a>
          </>
        )}
        <div className="login-foot">Sign-in links expire after 7 days</div>
      </div>
    </div>
  );
}

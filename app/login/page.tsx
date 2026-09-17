import { redirect } from "next/navigation";
import { getCurrentUser, portalFor } from "@/lib/auth/session";
import { homeForPortal } from "@/lib/constants";
import { LoginForm } from "@/components/LoginForm";

export default async function LoginPage() {
  const user = await getCurrentUser();
  if (user) redirect("/" + homeForPortal(portalFor(user)));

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
        <p className="login-lead">
          Single-cycle Training Needs Analysis &amp; Identification. Sign in to your portal.
        </p>
        <LoginForm />
        <div className="login-foot">Localhost build · role-based access</div>
      </div>
    </div>
  );
}

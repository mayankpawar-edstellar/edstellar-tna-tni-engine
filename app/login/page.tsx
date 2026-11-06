import { redirect } from "next/navigation";
import { getCurrentUser, getCurrentStaff } from "@/lib/auth/session";
import { homeForRole } from "@/lib/constants";
import { LoginForm } from "@/components/LoginForm";
import { AuthCard } from "@/components/AuthCard";

export default async function LoginPage() {
  const user = await getCurrentUser();
  if (user) redirect(user.profileComplete ? "/" + homeForRole(user.role) : "/profile");
  if (await getCurrentStaff()) redirect("/edstellar");

  return (
    <AuthCard foot={<>New to Edstellar TNA / TNI? <a href="/onboard">Onboard your organisation</a></>}>
      <p className="login-lead">Training Needs Analysis &amp; Identification. Sign in with the account your organisation invited you to.</p>
      <LoginForm />
    </AuthCard>
  );
}

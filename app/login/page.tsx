import { redirect } from "next/navigation";
import { getCurrentUser, getCurrentStaff } from "@/lib/auth/session";
import { homeForRole } from "@/lib/constants";
import { LoginForm } from "@/components/LoginForm";
import { AuthCard } from "@/components/AuthCard";
import { getT } from "@/lib/i18n/server";

export default async function LoginPage() {
  const user = await getCurrentUser();
  if (user) redirect(user.profileComplete ? "/" + homeForRole(user.role) : "/profile");
  if (await getCurrentStaff()) redirect("/edstellar");
  const t = await getT();

  return (
    <AuthCard foot={<>{t("New to Edstellar TNA / TNI?")} <a href="/onboard">{t("Onboard your organisation")}</a></>}>
      <p className="login-lead">{t("Training Needs Analysis & Identification. Sign in with the account your organisation invited you to.")}</p>
      <LoginForm />
    </AuthCard>
  );
}

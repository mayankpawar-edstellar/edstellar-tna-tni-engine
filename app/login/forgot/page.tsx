import { ForgotForm } from "@/components/LoginForm";
import { AuthCard } from "@/components/AuthCard";
import { getT } from "@/lib/i18n/server";

export default async function ForgotPage() {
  const t = await getT();
  return (
    <AuthCard foot={<a href="/login">{t("Back to sign in")}</a>}>
      <p className="login-lead">{t("Enter your work email and we'll send you a link to choose a new password.")}</p>
      <ForgotForm />
    </AuthCard>
  );
}

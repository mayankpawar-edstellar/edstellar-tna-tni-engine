import { ForgotForm } from "@/components/LoginForm";
import { AuthCard } from "@/components/AuthCard";

export default function ForgotPage() {
  return (
    <AuthCard foot={<a href="/login">Back to sign in</a>}>
      <p className="login-lead">Enter your work email and we&apos;ll send you a link to choose a new password.</p>
      <ForgotForm />
    </AuthCard>
  );
}

import { INDUSTRIES, REGIONS, SIZE_BANDS } from "@/lib/setup-templates";
import { CURRENCIES } from "@/lib/constants";
import { AuthCard } from "@/components/AuthCard";
import { OnboardForm } from "@/components/onboard/OnboardForm";

export const metadata = { title: "Onboard your organisation · Edstellar TNA / TNI" };

// Public organisation onboarding portal.
export default function OnboardPage() {
  return (
    <AuthCard wide foot={<>Already onboarded? <a href="/login">Sign in</a></>}>
      <p className="login-lead">
        Onboard your organisation to the Edstellar Training Needs Analysis &amp; Identification engine. Tell us about the
        organisation and this cycle — you&apos;ll become its <b>Super Admin</b> and we&apos;ll email you a link to set your password.
      </p>
      <OnboardForm
        industries={INDUSTRIES}
        regions={REGIONS}
        sizeBands={SIZE_BANDS}
        currencies={Object.entries(CURRENCIES).map(([code, c]) => ({ code, label: c.label }))}
      />
    </AuthCard>
  );
}

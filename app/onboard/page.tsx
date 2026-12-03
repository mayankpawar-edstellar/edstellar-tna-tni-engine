import { INDUSTRIES, REGIONS, SIZE_BANDS } from "@/lib/setup-templates";
import { CURRENCIES } from "@/lib/constants";
import { AuthCard } from "@/components/AuthCard";
import { OnboardForm } from "@/components/onboard/OnboardForm";
import { getT } from "@/lib/i18n/server";

export async function generateMetadata() {
  const t = await getT();
  return { title: t("Onboard your organisation · Edstellar TNA / TNI") };
}

// Public organisation onboarding portal.
export default async function OnboardPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const t = await getT();
  const p = (await searchParams).plan;
  const initialPlan = p === "trial" || p === "enterprise" ? p : null; // /onboard?plan=trial|enterprise preselects
  return (
    <AuthCard wide foot={<>{t("Already onboarded?")} <a href="/login">{t("Sign in")}</a></>}>
      <p className="login-lead">
        {(() => { const [a, b = ""] = t("Onboard your organisation to the Edstellar Training Needs Analysis & Identification engine. Tell us about the organisation and this cycle — you'll become its {role} and we'll email you a link to set your password.").split("{role}"); return <>{a}<b>{t("Super Admin")}</b>{b}</>; })()}
      </p>
      <OnboardForm
        industries={INDUSTRIES}
        regions={REGIONS}
        sizeBands={SIZE_BANDS}
        currencies={Object.entries(CURRENCIES).map(([code, c]) => ({ code, label: c.label }))}
        initialPlan={initialPlan}
      />
    </AuthCard>
  );
}

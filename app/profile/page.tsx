import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth/session";
import { homeForRole, ROLE_META } from "@/lib/constants";
import { loadProfileData, NO_MANAGER } from "@/lib/profile";
import { AuthCard } from "@/components/AuthCard";
import { ProfileForm } from "@/components/profile/ProfileForm";
import { getT } from "@/lib/i18n/server";

export const dynamic = "force-dynamic";

/** Puts `node` where `token` sits in an already-translated sentence (keeps inline markup). */
function wrap(s: string, token: string, node: React.ReactNode) {
  const [a, b = ""] = s.split(token);
  return <>{a}{node}{b}</>;
}
export async function generateMetadata() {
  const t = await getT();
  return { title: t("Your profile · Edstellar TNA / TNI") };
}

// First-sign-in profile. Also reachable later (?edit=1) to update the same details.
export default async function ProfilePage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const user = await requireUser({ allowIncompleteProfile: true });
  if (user.isPlatformStaff) redirect("/" + homeForRole(user.role));
  const sp = await searchParams;
  if (user.profileComplete && !sp.edit) redirect("/" + homeForRole(user.role));
  const d = await loadProfileData(user);
  const t = await getT();
  const e = d.employee;
  let ext: Record<string, string> = {};
  try { ext = e?.extendedJson ? JSON.parse(e.extendedJson) : {}; } catch { ext = {}; }
  const initial: Record<string, string | boolean> = {
    employeeCode: e?.employeeCode ?? "", fullName: e?.fullName || user.name, workEmail: user.email,
    department: e?.department ?? "", businessUnit: e?.businessUnit ?? "", jobRole: e?.jobRole ?? "", jobLevel: e?.jobLevel ?? "",
    manager: e ? (e.managerId ?? (user.profileComplete ? NO_MANAGER : "")) : "", secondaryManager: e?.secondaryManagerId ?? "",
    consent: e?.consent ?? false, location: e?.location ?? "", team: e?.team ?? "", employmentType: e?.employmentType ?? "",
    availableTrainingDays: e?.availableTrainingDays != null ? String(e.availableTrainingDays) : "",
    ...Object.fromEntries(Object.entries(ext).map(([k, v]) => ["x:" + k, String(v ?? "")])),
  };
  return (
    <AuthCard wide foot={<>{t("Signed in as {email}", { email: user.email })} · {t(ROLE_META[user.role].label)}</>}>
      <p className="login-lead">
        {user.profileComplete ? t("Update your details.") : <>{wrap(t("Welcome to {org}, {name}.", { name: user.name }), "{org}", <b>{d.orgName || t("the TNA / TNI Engine")}</b>)} {t("Before you continue, please complete your profile — these are the details we hold for everyone taking part in the training-needs cycle.")} {wrap(t("Fields marked {star} are required."), "{star}", <span style={{ color: "var(--g-hi)" }}>*</span>)}</>}
      </p>
      <ProfileForm
        fields={(d.ctx?.fields ?? []).map((f) => ({ key: f.key, label: f.label, req: f.req, dataType: f.dataType, options: f.options }))}
        initial={initial}
        lockedCode={!!e}
        bands={d.ctx?.bands ?? []}
        lists={{ ...(d.ctx?.lists ?? { departments: [], businessUnits: [], sites: [], teams: [] }), roles: d.roles }}
        people={d.people}
        editing={!!user.profileComplete}
      />
    </AuthCard>
  );
}

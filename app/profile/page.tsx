import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth/session";
import { homeForRole, ROLE_META } from "@/lib/constants";
import { loadProfileData, NO_MANAGER } from "@/lib/profile";
import { AuthCard } from "@/components/AuthCard";
import { ProfileForm } from "@/components/profile/ProfileForm";

export const dynamic = "force-dynamic";
export const metadata = { title: "Your profile · Edstellar TNA / TNI" };

// First-sign-in profile. Also reachable later (?edit=1) to update the same details.
export default async function ProfilePage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const user = await requireUser({ allowIncompleteProfile: true });
  if (user.isPlatformStaff) redirect("/" + homeForRole(user.role));
  const sp = await searchParams;
  if (user.profileComplete && !sp.edit) redirect("/" + homeForRole(user.role));
  const d = await loadProfileData(user);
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
    <AuthCard wide foot={<>Signed in as {user.email} · {ROLE_META[user.role].label}</>}>
      <p className="login-lead">
        {user.profileComplete ? "Update your details." : <>Welcome to <b>{d.orgName || "the TNA / TNI Engine"}</b>, {user.name}. Before you continue, please complete your profile — these are the details we hold for everyone taking part in the training-needs cycle. Fields marked <span style={{ color: "var(--g-hi)" }}>*</span> are required.</>}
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

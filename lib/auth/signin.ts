// Organisation-wide sign-in settings (BRD §11.6, v2.1) — Programme Admin. Stored in
// Organisation.extendedJson under "signIn" (OrgSettings in lib/rules.ts has no field for it).
// SSO, MFA and the tokenised email link need an identity provider / mail transport that this
// build does not ship; the settings are persisted and audited so the policy is recorded, and the
// current email-and-password sign-in keeps working until that infrastructure is configured.
import "server-only";
import { prisma } from "@/lib/db/prisma";
import { logActivity } from "@/lib/activity";
import type { SessionUser } from "@/lib/auth/session";

export interface SignInSettings {
  /** Single sign-on through the organisation's identity provider. */
  ssoEnabled: boolean;
  /** MFA for Programme Admin and HR Head — mandatory, cannot be switched off. */
  mfaAdmin: true;
  /** MFA for every other role. */
  mfaOthers: "optional" | "required";
}

export const DEFAULT_SIGNIN: SignInSettings = { ssoEnabled: false, mfaAdmin: true, mfaOthers: "optional" };

function parseExtended(json: string | null | undefined): Record<string, unknown> {
  try { const v = json ? JSON.parse(json) : {}; return v && typeof v === "object" && !Array.isArray(v) ? v : {}; } catch { return {}; }
}

export async function getSignInSettings(organisationId: string): Promise<SignInSettings> {
  const org = await prisma.organisation.findUnique({ where: { id: organisationId }, select: { extendedJson: true } });
  const raw = (parseExtended(org?.extendedJson).signIn ?? {}) as Partial<SignInSettings>;
  return {
    ssoEnabled: typeof raw.ssoEnabled === "boolean" ? raw.ssoEnabled : DEFAULT_SIGNIN.ssoEnabled,
    mfaAdmin: true,
    mfaOthers: raw.mfaOthers === "required" ? "required" : "optional",
  };
}

/** Merge a patch into the stored settings (other extendedJson keys preserved) and audit each change. */
export async function updateSignInSettings(
  organisationId: string,
  patch: { ssoEnabled?: boolean; mfaOthers?: "optional" | "required" },
  actor: SessionUser
): Promise<SignInSettings> {
  const org = await prisma.organisation.findUnique({ where: { id: organisationId }, select: { extendedJson: true } });
  const ext = parseExtended(org?.extendedJson);
  const before = await getSignInSettings(organisationId);
  const next: SignInSettings = {
    ssoEnabled: patch.ssoEnabled ?? before.ssoEnabled,
    mfaAdmin: true, // never switchable off
    mfaOthers: patch.mfaOthers ?? before.mfaOthers,
  };
  await prisma.organisation.update({ where: { id: organisationId }, data: { extendedJson: JSON.stringify({ ...ext, signIn: next }) } });
  const label: Record<string, string> = { ssoEnabled: "Single sign-on", mfaOthers: "MFA for other roles" };
  for (const k of ["ssoEnabled", "mfaOthers"] as const) {
    if (before[k] === next[k]) continue;
    await logActivity({
      actor, category: "Access",
      action: `Changed sign-in setting "${label[k]}": ${String(before[k])} → ${String(next[k])}`,
      entityType: "Organisation", entityId: organisationId,
      before: { [k]: before[k] }, after: { [k]: next[k] },
    });
  }
  return next;
}

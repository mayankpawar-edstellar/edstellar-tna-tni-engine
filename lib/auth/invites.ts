// Sign-in links: invitations (Invited → Active) and password resets, emailed to the person.
// Links carry the organisation id (`t`) so the landing page can find the account in that
// organisation's schema; Edstellar staff links use t=platform.
import "server-only";
import { randomBytes } from "crypto";
import { prisma, platformDb, currentTenant, inCurrentTenant } from "@/lib/db/prisma";
import { sendMail, actionEmail, appOrigin } from "@/lib/mail";
import { runInBackground } from "@/lib/jobs/background";
import { notify } from "@/lib/notify";
import { registerEmail } from "@/lib/platform/directory";
import { ROLE_META, isRole } from "@/lib/constants";
import { tx } from "@/lib/i18n/config";

export const INVITE_DAYS = 7;
const RESET_HOURS = 2;
const token = () => randomBytes(24).toString("base64url");

export interface LinkResult {
  link: string;
  expires: string;
  delivered: boolean;
}

async function orgName(): Promise<string> {
  const org = await prisma.organisation.findFirst({ orderBy: { createdAt: "desc" }, select: { name: true } });
  return org?.name || "your organisation";
}

/** Issue a fresh invitation link for a user in the CURRENT organisation and email it. */
export async function issueInvite(userId: string): Promise<LinkResult> {
  const { tenantId } = await currentTenant();
  const inviteToken = token();
  const inviteExpires = new Date(Date.now() + INVITE_DAYS * 24 * 3600 * 1000);
  const u = await prisma.user.update({ where: { id: userId }, data: { inviteToken, inviteExpires } });
  await registerEmail(u.email, tenantId);
  const link = `${await appOrigin()}/login/invite?t=${encodeURIComponent(tenantId)}&token=${inviteToken}`;
  const org = await orgName();
  const roleLabel = isRole(u.role) ? ROLE_META[u.role].label : u.role;
  const mail = actionEmail({
    heading: `You're invited to ${org}'s training-needs workspace`,
    lines: [
      `Hi ${u.name},`,
      `You have been given access to the Edstellar TNA / TNI Engine for ${org} as ${roleLabel}.`,
      "Use the button below to set your password. When you first sign in you will be asked to complete your profile.",
    ],
    cta: "Set your password",
    link,
    foot: `This link expires in ${INVITE_DAYS} days. If you weren't expecting it, you can ignore this email.`,
  });
  const sent = await sendMail({ to: u.email, subject: `Your sign-in link — ${org} · Edstellar TNA / TNI`, ...mail });
  // In-app record (outbox) — kept for the audit trail and the admin's "copy link" fallback.
  await notify({
    event: "user.invited",
    title: tx("You're invited to the TNA / TNI Engine"),
    body: `Hi ${u.name}, use this sign-in link to set your password (expires in ${INVITE_DAYS} days): ${link}`,
    recipientIds: [u.id],
    channel: "email",
    payload: { email: u.email, link, expires: inviteExpires.toISOString(), delivered: sent.delivered, error: sent.error },
  });
  return { link, expires: inviteExpires.toISOString(), delivered: sent.delivered };
}

/** Password-reset link for an Active organisation user (current organisation). */
export async function issueReset(userId: string): Promise<LinkResult> {
  const { tenantId } = await currentTenant();
  const resetToken = token();
  const resetExpires = new Date(Date.now() + RESET_HOURS * 3600 * 1000);
  const u = await prisma.user.update({ where: { id: userId }, data: { resetToken, resetExpires } });
  const link = `${await appOrigin()}/login/reset?t=${encodeURIComponent(tenantId)}&token=${resetToken}`;
  const mail = actionEmail({
    heading: "Reset your password",
    lines: [`Hi ${u.name},`, "We received a request to reset your Edstellar TNA / TNI password."],
    cta: "Choose a new password", link,
    foot: `This link expires in ${RESET_HOURS} hours. If you didn't ask for it, you can ignore this email.`,
  });
  const sent = await sendMail({ to: u.email, subject: "Reset your password · Edstellar TNA / TNI", ...mail });
  return { link, expires: resetExpires.toISOString(), delivered: sent.delivered };
}

/** Set-password / reset link for Edstellar staff (platform). */
export async function issueStaffReset(staffId: string, welcome = false): Promise<LinkResult> {
  const resetToken = token();
  const resetExpires = new Date(Date.now() + (welcome ? INVITE_DAYS * 24 : RESET_HOURS) * 3600 * 1000);
  const s = await platformDb().platformUser.update({ where: { id: staffId }, data: { resetToken, resetExpires } });
  const link = `${await appOrigin()}/login/reset?t=platform&token=${resetToken}`;
  const mail = actionEmail({
    heading: welcome ? "Your Edstellar portal access" : "Reset your password",
    lines: [`Hi ${s.name},`, welcome ? "An Edstellar portal account has been created for you. Set a password to sign in." : "We received a request to reset your Edstellar portal password."],
    cta: welcome ? "Set your password" : "Choose a new password", link,
  });
  const sent = await sendMail({ to: s.email, subject: welcome ? "Edstellar portal access" : "Reset your password · Edstellar portal", ...mail });
  return { link, expires: resetExpires.toISOString(), delivered: sent.delivered };
}

/**
 * Every active employee with a work email and no login gets an Invited account and a sign-in
 * email (role Manager when they have direct reports, else Employee). Emails go out in the
 * background so a large import does not wait on SMTP. Returns how many were invited.
 */
export async function inviteEmployeesWithoutLogin(organisationId: string): Promise<number> {
  const emps = await prisma.employee.findMany({
    where: { organisationId, active: true, workEmail: { not: null }, user: { is: null } },
    select: { id: true, fullName: true, workEmail: true, _count: { select: { reports: true } } },
  });
  const taken = new Set((await prisma.user.findMany({ select: { email: true } })).map((u) => u.email.toLowerCase()));
  const created: string[] = [];
  for (const e of emps) {
    const email = e.workEmail!.trim().toLowerCase();
    if (!email.includes("@") || taken.has(email)) continue;
    taken.add(email);
    const u = await prisma.user.create({
      data: { email, name: e.fullName, role: e._count.reports > 0 ? "MANAGER" : "EMPLOYEE", status: "Invited", active: true, employeeId: e.id },
    });
    created.push(u.id);
  }
  if (created.length) {
    const run = await inCurrentTenant(async () => {
      for (const id of created) {
        try { await issueInvite(id); } catch (err) { console.error("[invites] failed for user", id, err); }
      }
    });
    runInBackground(run, "invites");
  }
  return created.length;
}

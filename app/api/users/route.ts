import { NextResponse } from "next/server";
import { randomBytes } from "crypto";
import { z } from "zod";
import { prisma } from "@/lib/db/prisma";
import { requireApiUser, handle } from "@/lib/api";
import { assertCan } from "@/lib/auth/scope";
import { isRole, ROLE_META, type Role } from "@/lib/constants";
import { logActivity } from "@/lib/activity";
import { notify } from "@/lib/notify";

// User management & role assignment (BRD §11, v2.1) — Programme Admin only.
// Lifecycle: Invite (Employee scope, status Invited, tokenised sign-in link) → Active (link used)
// → Deactivated (sign-in revoked immediately; records + audit history kept) → Reactivate (restores
// the previous role). Invite, role change, deactivate and reactivate are all audited (before/after).
const schema = z.object({ action: z.string() }).passthrough();

const INVITE_DAYS = 7;
const roleLabel = (r: string) => (isRole(r) ? ROLE_META[r].label : r);

/** Absolute origin for the sign-in link (proxy-aware). */
function originOf(req: Request): string {
  const h = req.headers;
  const host = h.get("x-forwarded-host") ?? h.get("host");
  const proto = h.get("x-forwarded-proto") ?? (host?.startsWith("localhost") ? "http" : "https");
  return host ? `${proto}://${host}` : new URL(req.url).origin;
}

/** Issue a fresh invite token and record the "sign-in link" notification for the invitee. */
async function issueInvite(req: Request, userId: string, name: string, email: string) {
  const inviteToken = randomBytes(24).toString("base64url");
  const inviteExpires = new Date(Date.now() + INVITE_DAYS * 24 * 3600 * 1000);
  await prisma.user.update({ where: { id: userId }, data: { inviteToken, inviteExpires } });
  const link = `${originOf(req)}/login/invite?token=${inviteToken}`;
  // No mail transport ships with this build: the email-channel notification is the outbox record
  // (an SES/SendGrid adapter plugs in at lib/notify's deliver seam); the admin also gets the link.
  await notify({
    event: "user.invited",
    title: "You're invited to the TNA / TNI Engine",
    body: `Hi ${name}, you have been invited to the training-needs cycle. Use this sign-in link to set your password and activate your account (expires in ${INVITE_DAYS} days): ${link}`,
    recipientIds: [userId],
    channel: "email",
    payload: { email, link, expires: inviteExpires.toISOString() },
  });
  return { link, expires: inviteExpires.toISOString() };
}

export async function POST(req: Request) {
  return handle(async () => {
    const user = await requireApiUser();
    assertCan(user, "users.manage", "F"); // Programme Admin only
    const p = schema.parse(await req.json()) as Record<string, unknown>;
    const S = (k: string) => (typeof p[k] === "string" ? (p[k] as string).trim() : "");

    switch (p.action) {
      // Invite (name + email) → Employee-role account in Invited status; role/scope assigned afterwards.
      // "createUser" is kept as an alias so older clients still work, but no default password is set.
      case "invite":
      case "createUser": {
        const email = S("email").toLowerCase(), name = S("name");
        if (!name || !z.string().email().safeParse(email).success) return NextResponse.json({ error: "A name and a valid email are required." }, { status: 400 });
        if (await prisma.user.findUnique({ where: { email } })) return NextResponse.json({ error: "A user with that email already exists." }, { status: 409 });
        // Link the matching employee record (by work email) when it is not already linked.
        const emp = await prisma.employee.findFirst({ where: { workEmail: { equals: email, mode: "insensitive" }, user: { is: null } }, select: { id: true } });
        const u = await prisma.user.create({
          data: { email, name, role: "EMPLOYEE", status: "Invited", active: true, passwordHash: null, employeeId: emp?.id ?? null },
        });
        const inv = await issueInvite(req, u.id, name, email);
        await logActivity({
          actor: user, category: "Access", action: `Invited ${name} (${email}) as Employee`,
          entityType: "User", entityId: u.id, before: null, after: { status: "Invited", role: "EMPLOYEE", employeeLinked: !!emp },
        });
        return NextResponse.json({ ok: true, id: u.id, ...inv });
      }
      case "resendInvite": {
        const u = await prisma.user.findUnique({ where: { id: S("userId") } });
        if (!u) return NextResponse.json({ error: "Not found" }, { status: 404 });
        if (u.status !== "Invited") return NextResponse.json({ error: "Only invited users can be sent a new sign-in link." }, { status: 400 });
        const inv = await issueInvite(req, u.id, u.name, u.email);
        await logActivity({ actor: user, category: "Access", action: `Re-sent sign-in link to ${u.name}`, entityType: "User", entityId: u.id });
        return NextResponse.json({ ok: true, ...inv });
      }
      case "assignRole": {
        const role = S("role");
        if (!isRole(role)) return NextResponse.json({ error: "Invalid role" }, { status: 400 });
        const before = await prisma.user.findUnique({ where: { id: S("userId") } });
        if (!before) return NextResponse.json({ error: "Not found" }, { status: 404 });
        if (before.id === user.id) return NextResponse.json({ error: "You cannot change your own role." }, { status: 400 });
        if (before.status === "Deactivated") return NextResponse.json({ error: "Reactivate the user before changing their role." }, { status: 400 });
        if (before.role === role) return NextResponse.json({ ok: true });
        await prisma.user.update({ where: { id: before.id }, data: { role } });
        await logActivity({
          actor: user, category: "Access", action: `Changed role for ${before.name}: ${roleLabel(before.role)} → ${roleLabel(role)}`,
          entityType: "User", entityId: before.id, before: { role: before.role }, after: { role },
        });
        return NextResponse.json({ ok: true });
      }
      case "linkEmployee": {
        const employeeId = S("employeeId") || null;
        const before = await prisma.user.findUnique({ where: { id: S("userId") }, select: { employeeId: true } });
        try {
          const u = await prisma.user.update({ where: { id: S("userId") }, data: { employeeId } });
          await logActivity({ actor: user, category: "Access", action: `${employeeId ? "Linked" : "Unlinked"} employee record for ${u.name}`, entityType: "User", entityId: u.id, before: { employeeId: before?.employeeId ?? null }, after: { employeeId } });
          return NextResponse.json({ ok: true });
        } catch {
          return NextResponse.json({ error: "That employee record is already linked to another user." }, { status: 409 });
        }
      }
      case "deactivate":
      case "reactivate":
      case "toggleActive": {
        const u = await prisma.user.findUnique({ where: { id: S("userId") } });
        if (!u) return NextResponse.json({ error: "Not found" }, { status: 404 });
        const deactivate = p.action === "deactivate" || (p.action === "toggleActive" && u.status !== "Deactivated");
        if (deactivate) {
          if (u.id === user.id) return NextResponse.json({ error: "You cannot deactivate your own account." }, { status: 400 });
          if (u.status === "Deactivated") return NextResponse.json({ ok: true });
          if (u.role === "PROGRAM_ADMIN") {
            const others = await prisma.user.count({ where: { role: "PROGRAM_ADMIN", status: "Active", id: { not: u.id } } });
            if (!others) return NextResponse.json({ error: "At least one active Programme Admin is required." }, { status: 400 });
          }
          // Sign-in is revoked on the next request: getCurrentUser re-checks status per request.
          await prisma.user.update({ where: { id: u.id }, data: { status: "Deactivated", active: false, previousRole: u.role, inviteToken: null, inviteExpires: null } });
          await logActivity({
            actor: user, category: "Access", action: `Deactivated ${u.name} (sign-in revoked; records kept)`,
            entityType: "User", entityId: u.id, before: { status: u.status, role: u.role }, after: { status: "Deactivated", role: u.role },
          });
        } else {
          if (u.status !== "Deactivated") return NextResponse.json({ ok: true });
          const role: Role = isRole(u.previousRole) ? u.previousRole : isRole(u.role) ? u.role : "EMPLOYEE";
          // A user who never set a password goes back to Invited (a fresh sign-in link is needed).
          const status = u.passwordHash ? "Active" : "Invited";
          await prisma.user.update({ where: { id: u.id }, data: { status, active: true, role, previousRole: null } });
          let inv: { link: string; expires: string } | null = null;
          if (status === "Invited") inv = await issueInvite(req, u.id, u.name, u.email);
          await logActivity({
            actor: user, category: "Access", action: `Reactivated ${u.name} as ${roleLabel(role)}`,
            entityType: "User", entityId: u.id, before: { status: "Deactivated", role: u.role }, after: { status, role },
          });
          return NextResponse.json({ ok: true, ...(inv ?? {}) });
        }
        return NextResponse.json({ ok: true });
      }
      default:
        return NextResponse.json({ error: "Unknown action" }, { status: 400 });
    }
  });
}

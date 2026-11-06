// NotifyEngine — role-aware notification delivery (BRD §9).
// Transport is pluggable: dev writes an in-app record (+ console). Email adapters
// (SES/SendGrid) plug in at the `deliver` seam later. Approval routes/escalation build on this.
import "server-only";
import { prisma } from "@/lib/db/prisma";
import type { Role } from "@/lib/constants";

export interface NotifyInput {
  event: string; // e.g. "survey.invite.self" (BRD §9.1)
  title: string;
  body?: string;
  // Target either explicit user ids or all users holding a role.
  recipientIds?: string[];
  recipientRoles?: Role[];
  payload?: unknown;
  channel?: "inapp" | "email";
  /** In-app deep link: a view id, optionally with a query (e.g. "idp?employee=…"), resolved within the recipient's portal. */
  link?: string;
}

async function resolveRecipients(input: NotifyInput): Promise<string[]> {
  const ids = new Set(input.recipientIds ?? []);
  if (input.recipientRoles?.length) {
    // Organisation owners (Super Admin / Admin) hold every admin authority, so they receive what
    // goes to the Programme Admin or HR Head. Edstellar staff shadow accounts never receive mail.
    const roles = new Set<string>(input.recipientRoles);
    if (roles.has("PROGRAM_ADMIN") || roles.has("HR_HEAD")) { roles.add("SUPER_ADMIN"); roles.add("ADMIN"); }
    const users = await prisma.user.findMany({
      where: { role: { in: [...roles] }, active: true, status: { not: "Deactivated" }, isPlatformStaff: false },
      select: { id: true },
    });
    users.forEach((u) => ids.add(u.id));
  }
  return [...ids];
}

/** Emit a notification to the resolved recipients. Returns the number delivered. */
export async function notify(input: NotifyInput): Promise<number> {
  const recipients = await resolveRecipients(input);
  const channel = input.channel ?? "inapp";
  const payloadJson = input.payload !== undefined ? JSON.stringify(input.payload) : null;

  if (recipients.length === 0) {
    // System-wide/no-recipient event: still record once with no recipient for the feed.
    await prisma.notification.create({
      data: { event: input.event, title: input.title, body: input.body, payloadJson, channel, link: input.link },
    });
    return 0;
  }

  await prisma.notification.createMany({
    data: recipients.map((rid) => ({
      recipientId: rid,
      event: input.event,
      title: input.title,
      body: input.body,
      payloadJson,
      channel,
      link: input.link,
    })),
  });

  if (process.env.NODE_ENV !== "production") {
    console.log(`[notify] ${input.event} → ${recipients.length} recipient(s): ${input.title}`);
  }
  return recipients.length;
}

// Deep-link helpers (pure): build a `link` for notify(), resolve it within the recipient's portal.
export { viewLink, resolveNotificationHref } from "@/lib/notify/links";

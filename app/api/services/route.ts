import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db/prisma";
import { requireApiUser, handle } from "@/lib/api";
import { assertCan } from "@/lib/auth/scope";
import { getActiveOrg } from "@/lib/org";
import { logActivity } from "@/lib/activity";
import { notify } from "@/lib/notify";
import { getT } from "@/lib/i18n/server";
import { tx } from "@/lib/i18n/config";

// Edstellar Services request (BRD v2.1 §7.4) — a bridge, not a marketplace. Persisted as a
// ServiceRequest, Edstellar is notified, the requester gets a confirmation, one Activity Log entry.
const schema = z.object({
  services: z.array(z.string().trim().min(1).max(120)).max(30),
  scope: z.string().max(1000).optional(),
  timeline: z.string().max(80).optional(),
  budget: z.string().max(80).optional(),
  contact: z.string().max(300).optional(),
  notes: z.string().max(3000).optional(),
});

export async function POST(req: Request) {
  const t = await getT();
  return handle(async () => {
    const user = await requireApiUser();
    assertCan(user, "services.request", "F");
    const org = await getActiveOrg();
    if (!org) return NextResponse.json({ error: t("No cycle.") }, { status: 400 });
    const d = schema.parse(await req.json());
    const services = [...new Set(d.services)];
    if (services.length === 0) return NextResponse.json({ error: t("Select at least one service.") }, { status: 400 });
    const clean = (s?: string) => (s && s.trim() ? s.trim() : null);

    const sr = await prisma.serviceRequest.create({
      data: {
        organisationId: org.id, servicesJson: JSON.stringify(services), scope: clean(d.scope), timeline: clean(d.timeline),
        budget: clean(d.budget), contact: clean(d.contact), notes: clean(d.notes), requestedById: user.id, requestedByName: user.name,
      },
    });
    const summary = [`Services: ${services.join(", ")}`, sr.scope && `Scope: ${sr.scope}`, sr.timeline && `Timeline: ${sr.timeline}`, sr.budget && `Budget: ${sr.budget}`, sr.contact && `Contact: ${sr.contact}`].filter(Boolean).join(" · ");
    const payload = { requestId: sr.id, organisation: org.name, services, scope: sr.scope, timeline: sr.timeline, budget: sr.budget, contact: sr.contact, notes: sr.notes, requestedBy: user.name };

    // Notify Edstellar: an email-channel record to the configured address, else the PA / HR Head in-app.
    const to = process.env.EDSTELLAR_NOTIFY_EMAIL?.trim();
    if (to) await notify({ event: "services.request", channel: "email", title: `Edstellar Services request — ${org.name}`, body: summary, payload: { ...payload, to } });
    else await notify({ event: "services.request", title: `Edstellar Services request submitted — ${org.name}`, body: summary, recipientRoles: ["PROGRAM_ADMIN", "HR_HEAD"], payload, link: "services" });
    // Confirmation to the requester.
    await notify({ event: "services.request.confirmation", title: tx("Your Edstellar Services request was received"), body: `Edstellar will follow up within two business days. ${summary}`, recipientIds: [user.id], payload, link: "services" });

    await logActivity({ actor: user, category: "Services", action: `Submitted an Edstellar Services request (${services.length} service${services.length === 1 ? "" : "s"})`, entityType: "ServiceRequest", entityId: sr.id, after: payload });
    return NextResponse.json({ ok: true, id: sr.id });
  });
}

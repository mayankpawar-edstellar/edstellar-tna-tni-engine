import { NextResponse } from "next/server";
import { z } from "zod";
import { platformDb } from "@/lib/db/prisma";
import { INDUSTRIES } from "@/lib/setup-templates";
import { emailInUse } from "@/lib/platform/directory";
import { newSchemaName, provisionTenant } from "@/lib/platform/tenants";
import { sendMail } from "@/lib/mail";
import { allow, clientIp } from "@/lib/ratelimit";
import { getT } from "@/lib/i18n/server";
import { tx } from "@/lib/i18n/config";

// Provisioning runs `prisma migrate deploy` for the new organisation's schema; allow it time.
export const maxDuration = 300;

// Public organisation onboarding. Two plans:
//  - Free trial: approved instantly — creates the organisation's own schema, records the page-1
//    details (Organisation Setup step 1), creates the person submitting as the Super Admin
//    (Invited) and emails them a sign-in link. The trial runs up to and including Consolidation.
//  - Enterprise: recorded as "pending_payment". Edstellar sends the invoice; once payment is
//    confirmed in the Edstellar portal the workspace is provisioned the same way, fully unlocked.
const opt = z.string().trim().max(200).optional().default("");
const dateStr = z.string().optional().default("").refine((v) => !v || !Number.isNaN(Date.parse(v)), "Invalid date");
const schema = z.object({
  org: z.object({
    industry: z.string().refine((v) => INDUSTRIES.includes(v), tx("Pick an industry.")),
    name: z.string().trim().min(2, tx("Organisation name is required.")).max(160),
    headcount: z.coerce.number({ message: tx("Employees in scope must be a positive whole number.") }).int(tx("Employees in scope must be a positive whole number.")).positive(tx("Employees in scope must be a positive whole number.")).max(10_000_000),
    sizeBand: opt,
    region: z.enum(["India", "EU", "US", "UK", "Middle East", "APAC"]),
    currency: z.enum(["INR", "USD", "EUR", "GBP", "AED"]),
    cycleName: z.string().trim().min(2, tx("Cycle name is required.")).max(160),
    cycleStart: dateStr,
    cycleEnd: dateStr,
    sponsor: opt,
    programmeOwner: opt,
    primaryContact: opt,
  }).superRefine((d, ctx) => {
    if (d.cycleStart && d.cycleEnd && new Date(d.cycleEnd) <= new Date(d.cycleStart)) ctx.addIssue({ code: "custom", path: ["cycleEnd"], message: tx("The cycle must end after it starts.") });
  }),
  admin: z.object({
    name: z.string().trim().min(2, tx("Your full name is required.")).max(120),
    email: z.string().trim().toLowerCase().email(tx("Enter a valid work email.")),
    designation: z.string().trim().min(2, tx("Your job title is required.")).max(120),
    phone: z.string().trim().max(40).optional().default(""),
  }),
  plan: z.enum(["trial", "enterprise"], { message: tx("Choose Free trial or Enterprise.") }),
  agree: z.literal(true, { message: tx("Please confirm you are authorised to onboard this organisation.") }),
  website: z.string().optional(), // honeypot — must stay empty
});

export async function POST(req: Request) {
  const t = await getT();
  const body = await req.json().catch(() => null);
  const parsed = schema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: t(parsed.error.issues[0]?.message ?? "Please check the form.") }, { status: 400 });
  const { org: o, admin, website, plan } = parsed.data;
  if (website) return NextResponse.json({ ok: true, email: admin.email }); // bot: pretend success
  if (!allow(`onboard:${await clientIp()}`, 5, 60 * 60_000)) {
    return NextResponse.json({ error: t("Too many onboarding requests from this network. Try again later.") }, { status: 429 });
  }
  if (await emailInUse(admin.email)) {
    return NextResponse.json({ error: t("That email already has an account. Sign in instead, or use “Forgot password”.") }, { status: 409 });
  }

  const db = platformDb();
  // One open Enterprise request per email (it has no user account until payment is confirmed).
  if (await db.tenant.findFirst({ where: { superAdminEmail: admin.email, status: "pending_payment" }, select: { id: true } })) {
    return NextResponse.json({ error: t("There is already an Enterprise request for that email. Edstellar will be in touch about payment.") }, { status: 409 });
  }
  const tenant = await db.tenant.create({
    data: {
      name: o.name, schemaName: newSchemaName(), status: plan === "trial" ? "provisioning" : "pending_payment", plan, industry: o.industry,
      superAdminName: admin.name, superAdminEmail: admin.email,
      detailsJson: JSON.stringify({ org: o, admin }),
    },
  });

  if (plan === "enterprise") {
    const staff = await db.platformUser.findMany({ where: { active: true }, select: { email: true } });
    for (const s of staff) {
      await sendMail({
        to: s.email,
        subject: `New Enterprise request — ${o.name}`,
        text: `${o.name} (${o.industry}, ${o.headcount} employees in scope, ${o.region}) has asked for Enterprise.\n\nContact: ${admin.name}, ${admin.designation} <${admin.email}>${admin.phone ? `, ${admin.phone}` : ""}\n\nSend the invoice / payment link, then open the Edstellar portal → Organisations → Details → "Payment received — activate" to provision the workspace and email the sign-in link.`,
      });
    }
    await sendMail({
      to: admin.email,
      subject: `Your Edstellar TNA / TNI Enterprise request — ${o.name}`,
      text: `Hello ${admin.name},\n\nThank you for choosing Edstellar TNA / TNI Enterprise for ${o.name}. Our team will contact you shortly with the invoice and payment details.\n\nAs soon as payment is confirmed your workspace is activated and we email you a link to sign in as Super Admin.\n\n— Edstellar`,
    });
    return NextResponse.json({ ok: true, email: admin.email, pendingPayment: true });
  }

  try {
    const sent = await provisionTenant(tenant.id);
    return NextResponse.json({ ok: true, email: admin.email, delivered: sent.delivered });
  } catch {
    return NextResponse.json({ error: t("We couldn't set up your organisation just now. Please try again in a few minutes — Edstellar has been notified.") }, { status: 500 });
  }
}

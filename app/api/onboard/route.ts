import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma, platformDb, withTenant, invalidateTenant } from "@/lib/db/prisma";
import { INDUSTRIES } from "@/lib/setup-templates";
import { emailInUse } from "@/lib/platform/directory";
import { newSchemaName, provisionSchema } from "@/lib/platform/tenants";
import { issueInvite } from "@/lib/auth/invites";
import { logActivity } from "@/lib/activity";
import { allow, clientIp } from "@/lib/ratelimit";

// Public organisation onboarding. Creates the organisation's own schema, records the page-1
// details (Organisation Setup step 1), creates the person submitting as the Super Admin
// (Invited) and emails them a sign-in link. Nothing else is accessible until they activate.
const opt = z.string().trim().max(200).optional().default("");
const dateStr = z.string().optional().default("").refine((v) => !v || !Number.isNaN(Date.parse(v)), "Invalid date");
const schema = z.object({
  org: z.object({
    industry: z.string().refine((v) => INDUSTRIES.includes(v), "Pick an industry."),
    name: z.string().trim().min(2, "Organisation name is required.").max(160),
    headcount: z.coerce.number({ message: "Employees in scope must be a positive whole number." }).int("Employees in scope must be a positive whole number.").positive("Employees in scope must be a positive whole number.").max(10_000_000),
    sizeBand: opt,
    region: z.enum(["India", "EU", "US", "UK", "Middle East", "APAC"]),
    currency: z.enum(["INR", "USD", "EUR", "GBP", "AED"]),
    cycleName: z.string().trim().min(2, "Cycle name is required.").max(160),
    cycleStart: dateStr,
    cycleEnd: dateStr,
    sponsor: opt,
    programmeOwner: opt,
    primaryContact: opt,
  }).superRefine((d, ctx) => {
    if (d.cycleStart && d.cycleEnd && new Date(d.cycleEnd) <= new Date(d.cycleStart)) ctx.addIssue({ code: "custom", path: ["cycleEnd"], message: "The cycle must end after it starts." });
  }),
  admin: z.object({
    name: z.string().trim().min(2, "Your full name is required.").max(120),
    email: z.string().trim().toLowerCase().email("Enter a valid work email."),
    designation: z.string().trim().min(2, "Your job title is required.").max(120),
    phone: z.string().trim().max(40).optional().default(""),
  }),
  agree: z.literal(true, { message: "Please confirm you are authorised to onboard this organisation." }),
  website: z.string().optional(), // honeypot — must stay empty
});

export async function POST(req: Request) {
  const body = await req.json().catch(() => null);
  const parsed = schema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Please check the form." }, { status: 400 });
  const { org: o, admin, website } = parsed.data;
  if (website) return NextResponse.json({ ok: true, email: admin.email }); // bot: pretend success
  if (!allow(`onboard:${await clientIp()}`, 5, 60 * 60_000)) {
    return NextResponse.json({ error: "Too many onboarding requests from this network. Try again later." }, { status: 429 });
  }
  if (await emailInUse(admin.email)) {
    return NextResponse.json({ error: "That email already has an account. Sign in instead, or use “Forgot password”." }, { status: 409 });
  }

  const db = platformDb();
  const tenant = await db.tenant.create({
    data: {
      name: o.name, schemaName: newSchemaName(), status: "provisioning", industry: o.industry,
      superAdminName: admin.name, superAdminEmail: admin.email,
      detailsJson: JSON.stringify({ org: o, admin }),
    },
  });

  try {
    await provisionSchema(tenant.schemaName);
    const sent = await withTenant(tenant.id, async () => {
      const org = await prisma.organisation.create({
        data: {
          name: o.name, industry: o.industry, sector: o.industry,
          declaredHeadcount: o.headcount, sizeBand: o.sizeBand || null, region: o.region, currency: o.currency,
          cycleName: o.cycleName, cycleStart: o.cycleStart ? new Date(o.cycleStart) : null, cycleEnd: o.cycleEnd ? new Date(o.cycleEnd) : null,
          sponsor: o.sponsor || null, programmeOwner: o.programmeOwner || null, primaryContact: o.primaryContact || `${admin.name} <${admin.email}>`,
          setupComplete: false, status: "setup",
          extendedJson: JSON.stringify({ onboarding: { submittedAt: new Date().toISOString(), superAdmin: admin } }),
        },
      });
      const u = await prisma.user.create({ data: { email: admin.email, name: admin.name, role: "SUPER_ADMIN", status: "Invited", active: true } });
      await logActivity({ actor: null, category: "Setup", action: `Organisation "${o.name}" onboarded by ${admin.name} (${admin.email}) — Super Admin invited`, entityType: "Organisation", entityId: org.id });
      return issueInvite(u.id);
    });
    await db.tenant.update({ where: { id: tenant.id }, data: { status: "active", activatedAt: new Date() } });
    invalidateTenant(tenant.id);
    return NextResponse.json({ ok: true, email: admin.email, delivered: sent.delivered });
  } catch (err) {
    console.error("[onboard] provisioning failed", err);
    await db.tenant.update({ where: { id: tenant.id }, data: { status: "failed", error: err instanceof Error ? err.message.slice(0, 2000) : String(err) } });
    return NextResponse.json({ error: "We couldn't set up your organisation just now. Please try again in a few minutes — Edstellar has been notified." }, { status: 500 });
  }
}

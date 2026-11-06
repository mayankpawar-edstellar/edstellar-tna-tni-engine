import { NextResponse } from "next/server";
import path from "path";
import { z } from "zod";
import { prisma } from "@/lib/db/prisma";
import { requireApiUser, handle } from "@/lib/api";
import { assertCan } from "@/lib/auth/scope";
import { getActiveOrg } from "@/lib/org";
import { logActivity } from "@/lib/activity";
import { modelHasBusinessUnits, INDUSTRIES } from "@/lib/setup-templates";
import { composeImportFields } from "@/lib/sanitise/fields";
import { setupMissing, SETUP_MISSING_PREFIX, HEADCOUNT_MSG, CYCLE_MSG } from "@/components/setup/rules";

const STORAGE = path.join(process.cwd(), "storage", "uploads");

const bandSchema = z.object({ code: z.string().min(1), label: z.string().optional().default("") });
const customSchema = z.object({
  f: z.string().trim().min(1, "Custom field name is required"),
  req: z.enum(["Required", "Optional", "Conditional"]).default("Optional"),
  dataType: z.enum(["text", "number", "date", "picklist"]).default("text"),
  options: z.array(z.string().trim().min(1)).optional(),
  source: z.enum(["Custom", "AI-proposed"]).default("Custom"),
});

const dateStr = z.string().optional().refine((v) => !v || !Number.isNaN(Date.parse(v)), "Invalid date");
const setupSchema = z.object({
  name: z.string().trim().default(""),
  industry: z.string().trim().default(""),
  hierarchyShape: z.union([z.enum(["Tall", "Flat", "Hybrid"]), z.literal("")]).default(""),
  operatingModel: z.union([z.enum(["Single-site", "Multi-site", "Matrix"]), z.literal("")]).default(""),
  sizeBand: z.string().optional(),
  // Employees in scope: a positive whole number (BRD v2.1 §7.1).
  headcount: z.coerce.number({ message: HEADCOUNT_MSG }).int(HEADCOUNT_MSG).positive(HEADCOUNT_MSG),
  region: z.enum(["India", "EU", "US", "UK", "Middle East", "APAC"]).optional(),
  currency: z.enum(["INR", "USD", "EUR", "GBP", "AED"]).default("INR"),
  logoPath: z.string().nullable().optional(),
  sponsor: z.string().optional(),
  programmeOwner: z.string().optional(),
  primaryContact: z.string().optional(),
  cycleName: z.string().trim().default(""),
  cycleStart: dateStr,
  cycleEnd: dateStr,
  vision: z.string().optional(),
  goals: z.string().optional(),
  priorities: z.string().optional(),
  standards: z.array(z.string().trim().min(1)).default([]),
  bands: z.array(bandSchema).min(1, "At least one job-level band must remain"),
  customFields: z.array(customSchema).default([]),
  complete: z.boolean().default(false),
}).superRefine((d, ctx) => {
  if (d.cycleStart && d.cycleEnd && new Date(d.cycleEnd) <= new Date(d.cycleStart)) {
    ctx.addIssue({ code: "custom", path: ["cycleEnd"], message: CYCLE_MSG });
  }
  const seen = new Set<string>();
  for (const s of d.standards) {
    const k = s.toLowerCase();
    if (seen.has(k)) ctx.addIssue({ code: "custom", path: ["standards"], message: `Duplicate standard: ${s}` });
    seen.add(k);
  }
  for (const c of d.customFields) {
    if (c.dataType === "picklist" && !(c.options && c.options.length)) ctx.addIssue({ code: "custom", path: ["customFields"], message: `Pick-list field "${c.f}" needs at least one option` });
  }
});

export async function GET() {
  return handle(async () => {
    const user = await requireApiUser();
    assertCan(user, "org.setup", "V");
    const org = await prisma.organisation.findFirst({
      orderBy: { createdAt: "desc" },
      include: { jobLevelBands: { orderBy: { rank: "asc" } }, customFields: true },
    });
    return NextResponse.json({ org });
  });
}

export async function POST(req: Request) {
  return handle(async () => {
    const user = await requireApiUser();
    assertCan(user, "org.setup", "F"); // only Programme Admin (BRD §11.5)

    const body = await req.json().catch(() => null);
    // Completion requires the five classifiers / names; nothing is saved otherwise.
    const missing = setupMissing(body && typeof body === "object" ? body : {});
    if (body?.complete && missing.length) return NextResponse.json({ error: `${SETUP_MISSING_PREFIX}${missing.join(", ")}` }, { status: 400 });
    const parsed = setupSchema.safeParse(body);
    if (!parsed.success) {
      const first = parsed.error.issues[0];
      return NextResponse.json({ error: first?.message || "Invalid setup data", details: parsed.error.flatten() }, { status: 400 });
    }
    const d = parsed.data;

    if (d.industry && !INDUSTRIES.includes(d.industry)) return NextResponse.json({ error: `Unknown industry: ${d.industry}` }, { status: 400 });

    // Custom field names: required, trimmed, unique (case-insensitive) and not clashing with the composed set.
    const builtIn = composeImportFields(d.industry, d.operatingModel || "Multi-site", []).map((f) => f.label.toLowerCase());
    const names = new Set<string>();
    for (const c of d.customFields) {
      const k = c.f.trim().toLowerCase();
      if (names.has(k) || builtIn.includes(k)) return NextResponse.json({ error: `A field named "${c.f.trim()}" already exists — field names must be unique.` }, { status: 400 });
      names.add(k);
    }
    const logoPath = d.logoPath && path.resolve(d.logoPath).startsWith(STORAGE + path.sep) ? path.resolve(d.logoPath) : undefined;

    const existing = await getActiveOrg();
    const data = {
      name: d.name,
      industry: d.industry || null,
      sector: d.industry || null,
      structureType: d.operatingModel || null, // structure type is derived from the operating model
      hierarchyShape: d.hierarchyShape || null,
      operatingModel: d.operatingModel || null,
      hasBusinessUnits: modelHasBusinessUnits(d.operatingModel),
      sizeBand: d.sizeBand ?? null,
      // Declared "employees in scope" stays separate from the applied population (organisation.headcount).
      declaredHeadcount: d.headcount,
      region: d.region ?? null,
      currency: d.currency,
      ...(logoPath ? { logoPath } : d.logoPath === null ? { logoPath: null } : {}),
      sponsor: d.sponsor ?? null,
      programmeOwner: d.programmeOwner ?? null,
      primaryContact: d.primaryContact ?? null,
      cycleName: d.cycleName || null,
      cycleStart: d.cycleStart ? new Date(d.cycleStart) : null,
      cycleEnd: d.cycleEnd ? new Date(d.cycleEnd) : null,
      vision: d.vision ?? null,
      goals: d.goals ?? null,
      priorities: d.priorities ?? null,
      standardsJson: JSON.stringify(d.standards),
      setupComplete: d.complete,
      status: d.complete ? "active" : "setup",
    };

    const org = existing
      ? await prisma.organisation.update({ where: { id: existing.id }, data })
      : await prisma.organisation.create({ data });

    // Replace bands and custom fields (setup is authoritative). Codes are system-assigned L1…Ln.
    await prisma.jobLevelBand.deleteMany({ where: { organisationId: org.id } });
    await prisma.jobLevelBand.createMany({
      data: d.bands.map((b, i) => ({
        organisationId: org.id,
        code: "L" + (i + 1),
        name: b.label?.trim() || "L" + (i + 1),
        rank: i,
      })),
    });
    await prisma.customFieldDef.deleteMany({ where: { organisationId: org.id } });
    if (d.customFields.length) {
      await prisma.customFieldDef.createMany({
        data: d.customFields.map((c) => ({
          organisationId: org.id, name: c.f.trim(), requirement: c.req, source: c.source,
          dataType: c.dataType, optionsJson: c.dataType === "picklist" && c.options?.length ? JSON.stringify(c.options) : null,
        })),
      });
    }

    // Ensure the three import-source slots exist for the intake hub.
    for (const source of ["employeeMaster", "jd", "competencyFramework"]) {
      await prisma.importBatch.upsert({
        where: { organisationId_source: { organisationId: org.id, source } },
        update: {},
        create: { organisationId: org.id, source },
      });
    }

    await logActivity({
      actor: user,
      category: "Setup",
      action: d.complete ? `Completed organisation setup (${d.name})` : `Saved organisation setup draft (${d.name})`,
      entityType: "Organisation",
      entityId: org.id,
      before: existing ? { industry: existing.industry, operatingModel: existing.operatingModel, hierarchyShape: existing.hierarchyShape, declaredHeadcount: existing.declaredHeadcount } : undefined,
      after: { industry: d.industry, operatingModel: d.operatingModel, hierarchyShape: d.hierarchyShape, declaredHeadcount: d.headcount, bands: d.bands.length, customFields: d.customFields.length },
    });

    return NextResponse.json({ ok: true, orgId: org.id });
  });
}

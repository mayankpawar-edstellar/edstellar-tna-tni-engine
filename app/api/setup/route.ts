import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db/prisma";
import { requireApiUser, handle } from "@/lib/api";
import { assertCan } from "@/lib/auth/scope";
import { getActiveOrg } from "@/lib/org";
import { logActivity } from "@/lib/activity";
import { modelHasBusinessUnits } from "@/lib/setup-templates";

const bandSchema = z.object({ code: z.string().min(1), label: z.string().optional().default("") });
const customSchema = z.object({
  f: z.string().min(1),
  req: z.enum(["Required", "Optional", "Conditional"]).default("Optional"),
});

const setupSchema = z.object({
  name: z.string().min(1),
  industry: z.string().min(1),
  hierarchyShape: z.enum(["Tall", "Flat", "Hybrid"]),
  operatingModel: z.enum(["Single-site", "Multi-site", "Matrix"]),
  sizeBand: z.string().optional(),
  headcount: z.coerce.number().int().min(0).default(0),
  region: z.string().optional(),
  currency: z.enum(["INR", "USD", "EUR", "GBP", "AED"]).default("INR"),
  sponsor: z.string().optional(),
  programmeOwner: z.string().optional(),
  primaryContact: z.string().optional(),
  cycleName: z.string().optional(),
  cycleStart: z.string().optional(),
  cycleEnd: z.string().optional(),
  vision: z.string().optional(),
  goals: z.string().optional(),
  priorities: z.string().optional(),
  standards: z.array(z.string()).default([]),
  bands: z.array(bandSchema).min(1),
  customFields: z.array(customSchema).default([]),
  complete: z.boolean().default(false),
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

    const parsed = setupSchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid setup data", details: parsed.error.flatten() }, { status: 400 });
    }
    const d = parsed.data;
    const existing = await getActiveOrg();

    const data = {
      name: d.name,
      industry: d.industry,
      sector: d.industry,
      structureType: d.operatingModel,
      hierarchyShape: d.hierarchyShape,
      operatingModel: d.operatingModel,
      hasBusinessUnits: modelHasBusinessUnits(d.operatingModel),
      sizeBand: d.sizeBand ?? null,
      headcount: d.headcount,
      region: d.region ?? null,
      currency: d.currency,
      sponsor: d.sponsor ?? null,
      programmeOwner: d.programmeOwner ?? null,
      primaryContact: d.primaryContact ?? null,
      cycleName: d.cycleName ?? null,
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

    // Replace bands and custom fields (setup is authoritative).
    await prisma.jobLevelBand.deleteMany({ where: { organisationId: org.id } });
    await prisma.jobLevelBand.createMany({
      data: d.bands.map((b, i) => ({
        organisationId: org.id,
        code: b.code,
        name: b.label?.trim() || b.code,
        rank: i,
      })),
    });
    await prisma.customFieldDef.deleteMany({ where: { organisationId: org.id } });
    if (d.customFields.length) {
      await prisma.customFieldDef.createMany({
        data: d.customFields.map((c) => ({ organisationId: org.id, name: c.f, requirement: c.req })),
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
    });

    return NextResponse.json({ ok: true, orgId: org.id });
  });
}

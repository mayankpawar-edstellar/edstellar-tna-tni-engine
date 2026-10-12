import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db/prisma";
import { requireApiUser, handle } from "@/lib/api";
import { assertCan } from "@/lib/auth/scope";
import { getActiveOrg } from "@/lib/org";
import { logActivity } from "@/lib/activity";

// Create/configure the survey (Programme Admin). The survey can only be built once the framework
// is locked (BRD §11.5). The admin sets questions per skill / per competency and generates the
// questions (prototype v2.0); once the HR Head has locked the instrument it is read-only.
const schema = z.object({
  action: z.enum(["configure", "generate"]).optional().default("configure"),
  qPerSkill: z.number().int().min(1).max(5).optional(),
  qPerComp: z.number().int().min(1).max(8).optional(),
  selfEnabled: z.boolean().optional(),
  managerEnabled: z.boolean().optional(),
  opensAt: z.string().optional(),
  closesAt: z.string().optional(),
});

export async function GET() {
  return handle(async () => {
    const user = await requireApiUser();
    assertCan(user, "survey.configure", "V");
    const org = await getActiveOrg();
    if (!org) return NextResponse.json({ survey: null });
    const survey = await prisma.survey.findFirst({ where: { organisationId: org.id }, orderBy: { createdAt: "desc" } });
    return NextResponse.json({ survey });
  });
}

export async function POST(req: Request) {
  return handle(async () => {
    const user = await requireApiUser();
    assertCan(user, "survey.configure", "F");
    const org = await getActiveOrg();
    if (!org) return NextResponse.json({ error: "Complete setup first." }, { status: 400 });

    const locked = await prisma.frameworkVersion.findFirst({ where: { organisationId: org.id, current: true, status: "locked" } });
    if (!locked) return NextResponse.json({ error: "The framework must be locked before a survey can be built (BRD §11.5)." }, { status: 409 });

    const d = schema.parse(await req.json().catch(() => ({})));
    const existing = await prisma.survey.findFirst({ where: { organisationId: org.id }, orderBy: { createdAt: "desc" } });
    if (existing?.instrumentLocked && (d.action === "generate" || d.qPerSkill !== undefined || d.qPerComp !== undefined)) {
      return NextResponse.json({ error: "The instrument is locked by the HR Head — unlock it to change the questions." }, { status: 409 });
    }
    const data = {
      frameworkVersion: locked.version,
      selfEnabled: d.selfEnabled ?? existing?.selfEnabled ?? true,
      managerEnabled: d.managerEnabled ?? existing?.managerEnabled ?? true,
      ...(d.qPerSkill !== undefined ? { qPerSkill: d.qPerSkill } : {}),
      ...(d.qPerComp !== undefined ? { qPerComp: d.qPerComp } : {}),
      ...(d.action === "generate" ? { generatedAt: new Date() } : {}),
      opensAt: d.opensAt ? new Date(d.opensAt) : undefined,
      closesAt: d.closesAt ? new Date(d.closesAt) : undefined,
    };
    const survey = existing
      ? await prisma.survey.update({ where: { id: existing.id }, data })
      : await prisma.survey.create({ data: { organisationId: org.id, ...data } });

    const action = d.action === "generate"
      ? `${existing?.generatedAt ? "Regenerated" : "Generated"} survey questions (${survey.qPerSkill}/skill, ${survey.qPerComp}/competency) from Framework ${locked.version}`
      : d.qPerSkill !== undefined || d.qPerComp !== undefined
        ? `Set questions per skill to ${survey.qPerSkill} and per competency to ${survey.qPerComp}`
        : existing ? "Updated survey configuration" : "Created survey from locked framework";
    await logActivity({ actor: user, category: "Survey", action, entityType: "Survey", entityId: survey.id });
    return NextResponse.json({ ok: true, survey });
  });
}

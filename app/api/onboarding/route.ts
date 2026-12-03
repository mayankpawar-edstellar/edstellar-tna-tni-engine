import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db/prisma";
import { requireApiUser, handle } from "@/lib/api";
import { assertCan } from "@/lib/auth/scope";
import { getActiveOrg } from "@/lib/org";
import { logActivity } from "@/lib/activity";
import { getT } from "@/lib/i18n/server";

// Getting started: job titles added by hand (Role rows). A JD workbook imported later attaches
// skills / competencies to the same titles; titles already mapped can't be removed here.
const schema = z.object({
  action: z.enum(["addJobTitle", "removeJobTitle"]),
  title: z.string().trim().max(160).optional(),
  department: z.string().trim().max(160).optional(),
  jobLevel: z.string().trim().max(60).optional(),
  id: z.string().optional(),
});

export async function POST(req: Request) {
  const t = await getT();
  return handle(async () => {
    const user = await requireApiUser();
    assertCan(user, "framework.authoring", "E");
    const org = await getActiveOrg();
    if (!org) return NextResponse.json({ error: t("Organisation not found.") }, { status: 400 });
    const p = schema.safeParse(await req.json().catch(() => null));
    if (!p.success) return NextResponse.json({ error: t("Invalid request") }, { status: 400 });
    const fw = await prisma.frameworkVersion.findFirst({ where: { organisationId: org.id, current: true } });
    if (fw?.status === "locked") return NextResponse.json({ error: t("The framework is locked — unlock it to change job titles.") }, { status: 409 });

    if (p.data.action === "addJobTitle") {
      const titles = (p.data.title || "").split(/\n|;/).map((t) => t.trim()).filter(Boolean);
      if (!titles.length) return NextResponse.json({ error: t("Enter a job title.") }, { status: 400 });
      let added = 0;
      for (const title of titles) {
        const exists = await prisma.role.findFirst({ where: { organisationId: org.id, title: { equals: title, mode: "insensitive" } } });
        if (exists) continue;
        await prisma.role.create({ data: { organisationId: org.id, title, department: p.data.department || null, jobLevel: p.data.jobLevel || null } });
        added++;
      }
      if (!added) return NextResponse.json({ error: titles.length === 1 ? t("That job title already exists.") : t("Those job titles already exist.") }, { status: 409 });
      await logActivity({ actor: user, category: "Framework", action: `Added ${added} job title${added === 1 ? "" : "s"}: ${titles.join(", ")}`, entityType: "Role" });
      return NextResponse.json({ ok: true, added });
    }

    const role = await prisma.role.findFirst({ where: { id: p.data.id, organisationId: org.id }, include: { _count: { select: { roleSkills: true, roleCompetencies: true } } } });
    if (!role) return NextResponse.json({ error: t("Not found") }, { status: 404 });
    if (role._count.roleSkills || role._count.roleCompetencies) return NextResponse.json({ error: t("This job title already has skills or competencies mapped — change it in Framework instead.") }, { status: 409 });
    await prisma.role.delete({ where: { id: role.id } });
    await logActivity({ actor: user, category: "Framework", action: `Removed job title "${role.title}"`, entityType: "Role", entityId: role.id });
    return NextResponse.json({ ok: true });
  });
}

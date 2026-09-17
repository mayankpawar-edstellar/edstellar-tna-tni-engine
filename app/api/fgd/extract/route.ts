import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db/prisma";
import { requireApiUser, handle } from "@/lib/api";
import { assertCan } from "@/lib/auth/scope";
import { getActiveOrg } from "@/lib/org";
import { isConfigured } from "@/lib/ai/provider";
import { extractObservations } from "@/lib/ai/fgd-synthesis";
import { logActivity } from "@/lib/activity";

// AI-extract structured observations from raw session notes (BRD §6.6), for a focus group.
const schema = z.object({ notes: z.string().min(15), focusGroupId: z.string() });

async function resolveItem(organisationId: string, name: string) {
  if (!name || name.toLowerCase() === "net-new") return { type: "net-new", key: null as string | null };
  const skill = await prisma.skill.findFirst({ where: { organisationId, name, retired: false } });
  if (skill) return { type: "skill", key: skill.id };
  const comp = await prisma.competency.findFirst({ where: { organisationId, name, retired: false } });
  if (comp) return { type: "competency", key: comp.id };
  return { type: "net-new", key: null };
}

export async function POST(req: Request) {
  return handle(async () => {
    const user = await requireApiUser();
    assertCan(user, "fgd.manage", "E");
    if (!isConfigured()) return NextResponse.json({ error: "AI is not configured." }, { status: 503 });
    const org = await getActiveOrg();
    if (!org) return NextResponse.json({ error: "No cycle." }, { status: 400 });
    const d = schema.safeParse(await req.json().catch(() => null));
    if (!d.success) return NextResponse.json({ error: "Paste session notes (min 15 chars)." }, { status: 400 });

    const [skills, comps] = await Promise.all([
      prisma.skill.findMany({ where: { organisationId: org.id, retired: false }, select: { name: true } }),
      prisma.competency.findMany({ where: { organisationId: org.id, retired: false }, select: { name: true } }),
    ]);
    const canonical = [...skills.map((s) => s.name), ...comps.map((c) => c.name)];
    const extracted = await extractObservations(d.data.notes, canonical);

    let created = 0;
    for (const o of extracted) {
      const { type, key } = await resolveItem(org.id, o.linkedItemName);
      await prisma.observation.create({ data: { organisationId: org.id, focusGroupId: d.data.focusGroupId, linkedItemName: o.linkedItemName, linkedItemType: type, linkedItemKey: key, direction: o.direction, rootCause: o.rootCause, severity: o.severity, note: o.note, source: "ai" } });
      created++;
    }
    await logActivity({ actor: user, category: "Focus Groups", action: `AI extracted ${created} observations from notes`, entityType: "FocusGroup", entityId: d.data.focusGroupId });
    return NextResponse.json({ ok: true, extracted: created });
  });
}

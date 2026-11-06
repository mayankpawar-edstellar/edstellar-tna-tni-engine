import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db/prisma";
import { requireApiUser, handle } from "@/lib/api";
import { assertCan } from "@/lib/auth/scope";
import { getActiveOrg } from "@/lib/org";
import { assertAiStep, logAiAction } from "@/lib/ai/governance";
import { extractObservations } from "@/lib/ai/fgd-synthesis";

// AI-extract structured observations from raw session notes (BRD §6.6). Returns DRAFTS only — the
// facilitator Accepts, Modifies or discards each before it becomes a captured observation
// (human-in-the-loop, BRD §10.4). Gated by the "Focus-group synthesis" step control.
const schema = z.object({ notes: z.string().min(15), focusGroupId: z.string() });

export async function POST(req: Request) {
  return handle(async () => {
    const user = await requireApiUser();
    assertCan(user, "fgd.manage", "E");
    const { control } = await assertAiStep("Focus-group note extraction");
    const org = await getActiveOrg();
    if (!org) return NextResponse.json({ error: "No cycle." }, { status: 400 });
    const d = schema.safeParse(await req.json().catch(() => null));
    if (!d.success) return NextResponse.json({ error: "Paste session notes (min 15 chars)." }, { status: 400 });

    const [skills, comps] = await Promise.all([
      prisma.skill.findMany({ where: { organisationId: org.id, retired: false }, select: { name: true } }),
      prisma.competency.findMany({ where: { organisationId: org.id, retired: false }, select: { name: true } }),
    ]);
    const canonical = [...skills.map((s) => s.name), ...comps.map((c) => c.name)];
    const drafts = await extractObservations(d.data.notes, canonical);
    await logAiAction({ actor: user, step: "Focus-group note extraction", action: control, detail: `extracted ${drafts.length} draft observations from session notes`, entityType: "FocusGroup", entityId: d.data.focusGroupId });
    return NextResponse.json({ ok: true, drafts, control });
  });
}

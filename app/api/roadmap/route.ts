import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db/prisma";
import { requireApiUser, handle } from "@/lib/api";
import { assertCan } from "@/lib/auth/scope";
import { getActiveOrg } from "@/lib/org";
import { logActivity } from "@/lib/activity";
import { QUARTER_KEYS } from "@/lib/analysis/roadmap";

// Roadmap adjustments (prototype v2.0): move a programme to another quarter, or reset every
// programme back to the auto-sequence. Read-only once the training calendar is locked.
const schema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("move"), programmeId: z.string().min(1), quarter: z.enum(QUARTER_KEYS) }),
  z.object({ action: z.literal("reset") }),
]);

export async function POST(req: Request) {
  return handle(async () => {
    const user = await requireApiUser();
    assertCan(user, "roadmap.create", "E");
    const org = await getActiveOrg();
    if (!org) return NextResponse.json({ error: "No cycle." }, { status: 400 });
    const parsed = schema.safeParse(await req.json().catch(() => ({})));
    if (!parsed.success) return NextResponse.json({ error: "Invalid request." }, { status: 400 });

    const cal = await prisma.calendarPlan.findUnique({ where: { organisationId: org.id }, select: { status: true } });
    if (cal?.status === "locked") return NextResponse.json({ error: "The training calendar is locked — unlock it to re-sequence the roadmap." }, { status: 409 });

    if (parsed.data.action === "reset") {
      const r = await prisma.tniProgramme.updateMany({ where: { organisationId: org.id, quarterOverride: { not: null } }, data: { quarterOverride: null } });
      await logActivity({ actor: user, category: "Roadmap", action: `Reset the roadmap to the auto-sequence (${r.count} moved programme${r.count === 1 ? "" : "s"})`, entityType: "Roadmap", entityId: org.id });
      return NextResponse.json({ ok: true });
    }

    const { programmeId, quarter } = parsed.data;
    const prog = await prisma.tniProgramme.findFirst({ where: { id: programmeId, organisationId: org.id } });
    if (!prog) return NextResponse.json({ error: "Programme not found." }, { status: 404 });
    await prisma.tniProgramme.update({ where: { id: prog.id }, data: { quarterOverride: quarter } });
    await logActivity({ actor: user, category: "Roadmap", action: `Moved "${prog.name}" to ${quarter}`, entityType: "TniProgramme", entityId: prog.id, before: { quarter: prog.quarterOverride }, after: { quarter } });
    return NextResponse.json({ ok: true });
  });
}

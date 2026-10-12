import { NextResponse } from "next/server";
import { z } from "zod";
import { requireApiUser, handle } from "@/lib/api";
import { assertCan } from "@/lib/auth/scope";
import { getActiveOrg } from "@/lib/org";
import { generateProgrammes } from "@/lib/analysis/tni";
import { logActivity } from "@/lib/activity";
import { stepControl, logAiAction } from "@/lib/ai/governance";

const schema = z.object({ action: z.enum(["generate"]) });

export async function POST(req: Request) {
  return handle(async () => {
    const user = await requireApiUser();
    assertCan(user, "tni.generate", "F");
    const org = await getActiveOrg();
    if (!org) return NextResponse.json({ error: "No cycle." }, { status: 400 });
    schema.parse(await req.json());

    // Deduplication is rules-based here, but it is a governed AI step (BRD §10.4): record the
    // effective control. Manual (No-AI / step off) still runs the rules-based dedup.
    const { control } = await stepControl("Deduplication");
    const n = await generateProgrammes(org.id);
    await logAiAction({ actor: user, step: "Deduplication", action: control, detail: `${n} programme demand items (rules-based)`, entityType: "Organisation", entityId: org.id });
    await logActivity({ actor: user, category: "Report", action: `Generated ${n} TNI programme demand items`, entityType: "Organisation", entityId: org.id });
    return NextResponse.json({ ok: true, programmes: n });
  });
}

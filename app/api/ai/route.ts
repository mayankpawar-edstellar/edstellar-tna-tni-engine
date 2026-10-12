import { NextResponse } from "next/server";
import { z } from "zod";
import { requireApiUser, handle } from "@/lib/api";
import { assertCan } from "@/lib/auth/scope";
import { getActiveOrg } from "@/lib/org";
import { logActivity } from "@/lib/activity";
import { getAiGovernance, saveAiGovernance } from "@/lib/ai/governance";
import { AI_CONTROLS, AI_MODES, AI_STEPS } from "@/lib/ai/steps";

// AI governance (BRD §10.4): set the cycle's deployment mode, or one step's control / on-off.
// Programme Admin only (ai.configure F); every change is written to the audit log ("AI").
const schema = z.object({
  mode: z.enum(AI_MODES).optional(),
  step: z.enum(AI_STEPS).optional(),
  control: z.enum(AI_CONTROLS).optional(),
  off: z.boolean().optional(),
});

export async function POST(req: Request) {
  return handle(async () => {
    const user = await requireApiUser();
    assertCan(user, "ai.configure", "F");
    const org = await getActiveOrg();
    if (!org) return NextResponse.json({ error: "Complete organisation setup first." }, { status: 400 });
    const d = schema.parse(await req.json());
    const gov = await getAiGovernance();
    const changes: string[] = [];

    if (d.mode && d.mode !== gov.mode) {
      changes.push(`Set AI deployment mode to ${d.mode} (was ${gov.mode})`);
      gov.mode = d.mode;
    }
    if (d.step) {
      const s = gov.steps[d.step];
      if (d.control && d.control !== s.control) { changes.push(`Set "${d.step}" default to ${d.control} (was ${s.control})`); s.control = d.control; }
      if (typeof d.off === "boolean" && d.off !== s.off) { changes.push(`Switched AI ${d.off ? "off" : "on"} for "${d.step}"`); s.off = d.off; }
    }
    if (!changes.length) return NextResponse.json({ ok: true, unchanged: true });

    await saveAiGovernance(org.id, gov.mode, gov.steps);
    for (const action of changes) await logActivity({ actor: user, category: "AI", action, entityType: "Organisation", entityId: org.id });
    return NextResponse.json({ ok: true, mode: gov.mode, steps: gov.steps });
  });
}

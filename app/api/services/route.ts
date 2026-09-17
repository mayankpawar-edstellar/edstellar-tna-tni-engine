import { NextResponse } from "next/server";
import { z } from "zod";
import { requireApiUser, handle } from "@/lib/api";
import { assertCan } from "@/lib/auth/scope";
import { getActiveOrg } from "@/lib/org";
import { logActivity } from "@/lib/activity";
import { notify } from "@/lib/notify";

// Edstellar Services requirements request (BRD §7.4) — a bridge, not a marketplace. Logged only.
const schema = z.object({ services: z.array(z.string()), scope: z.string().optional(), timeline: z.string().optional(), budget: z.string().optional(), contact: z.string().optional() });

export async function POST(req: Request) {
  return handle(async () => {
    const user = await requireApiUser();
    assertCan(user, "services.request", "F");
    const org = await getActiveOrg();
    if (!org) return NextResponse.json({ error: "No cycle." }, { status: 400 });
    const d = schema.parse(await req.json());
    if (d.services.length === 0) return NextResponse.json({ error: "Select at least one service." }, { status: 400 });

    await logActivity({ actor: user, category: "Report", action: `Submitted an Edstellar Services request (${d.services.length} services)`, entityType: "Organisation", entityId: org.id });
    await notify({ event: "services.request", title: "Edstellar Services request submitted", recipientRoles: ["PROGRAM_ADMIN", "HR_HEAD"], body: d.services.join(", ") });
    return NextResponse.json({ ok: true });
  });
}

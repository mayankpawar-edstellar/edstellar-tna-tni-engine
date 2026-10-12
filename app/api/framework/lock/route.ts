import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db/prisma";
import { requireApiUser, handle } from "@/lib/api";
import { assertCan } from "@/lib/auth/scope";
import { getActiveOrg } from "@/lib/org";
import { logActivity } from "@/lib/activity";
import { notify } from "@/lib/notify";
import { ROLE_META } from "@/lib/constants";

// Lock / unlock + version the framework (BRD §6.3, §11.5): only the HR Head can lock or unlock.
// Open flags must be resolved before locking. Locking makes the spine read-only; unlocking
// re-opens it for editing (the governed exception to the Draft-only authoring rule).
const schema = z.object({ action: z.enum(["lock", "unlock"]).optional().default("lock"), note: z.string().optional() });

export async function POST(req: Request) {
  return handle(async () => {
    const user = await requireApiUser();
    assertCan(user, "framework.lock", "A"); // HR Head only (approver controls the lock state)
    const org = await getActiveOrg();
    if (!org) return NextResponse.json({ error: "Complete organisation setup first." }, { status: 400 });

    const body = schema.safeParse(await req.json().catch(() => ({})));
    const action = body.success ? body.data.action : "lock";
    const note = body.success ? body.data.note : undefined;

    // --- Unlock: re-open the locked framework for editing ---
    if (action === "unlock") {
      const current = await prisma.frameworkVersion.findFirst({ where: { organisationId: org.id, current: true } });
      if (!current) return NextResponse.json({ error: "No framework version to unlock." }, { status: 409 });
      if (current.status !== "locked") return NextResponse.json({ error: "The framework isn't locked." }, { status: 409 });
      await prisma.frameworkVersion.update({
        where: { id: current.id },
        data: { status: "draft", lockedByName: null, lockedAt: null, note: note ?? "Unlocked for editing" },
      });
      await prisma.organisation.update({ where: { id: org.id }, data: { frameworkVersion: "draft" } });
      await logActivity({ actor: user, category: "Framework", action: `Unlocked framework ${current.version} for editing`, entityType: "FrameworkVersion", entityId: current.id });
      await notify({ event: "framework.unlocked", title: `Framework ${current.version} unlocked for editing`, recipientRoles: ["PROGRAM_ADMIN", "DEPT_HEAD"], body: "The reference spine has been re-opened for editing and must be locked again before the survey." });
      return NextResponse.json({ ok: true, version: current.version, status: "draft" });
    }

    const open = await prisma.flagQueueItem.count({ where: { organisationId: org.id, status: "open" } });
    if (open > 0) {
      return NextResponse.json({ error: `Resolve the ${open} open flag${open > 1 ? "s" : ""} before locking the framework.` }, { status: 409 });
    }
    const skills = await prisma.skill.count({ where: { organisationId: org.id, retired: false } });
    if (skills === 0) {
      return NextResponse.json({ error: "The framework has no skills yet. Build it from JDs or add skills first." }, { status: 409 });
    }

    const version = await prisma.frameworkVersion.findFirst({ where: { organisationId: org.id, current: true } });
    if (!version) return NextResponse.json({ error: "No framework version to lock." }, { status: 409 });
    if (version.status === "locked") return NextResponse.json({ error: "Framework is already locked." }, { status: 409 });

    await prisma.frameworkVersion.update({
      where: { id: version.id },
      data: { status: "locked", lockedByName: user.name + " · " + ROLE_META[user.role].label, lockedAt: new Date(), note: note ?? version.note },
    });
    await prisma.organisation.update({ where: { id: org.id }, data: { frameworkVersion: version.version } });

    await logActivity({ actor: user, category: "Framework", action: `Locked framework ${version.version}`, entityType: "FrameworkVersion", entityId: version.id });
    await notify({ event: "framework.locked", title: `Framework ${version.version} approved and locked`, recipientRoles: ["PROGRAM_ADMIN", "DEPT_HEAD"], body: "The reference spine is locked. The survey can now be built." });

    return NextResponse.json({ ok: true, version: version.version });
  });
}

import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db/prisma";
import { requireApiUser, handle } from "@/lib/api";
import { assertCan } from "@/lib/auth/scope";
import { getActiveOrg } from "@/lib/org";
import { logActivity } from "@/lib/activity";
import { notify } from "@/lib/notify";
import { ROLE_META } from "@/lib/constants";
import { readProvenance } from "@/lib/framework/build";
import { nextMajor } from "@/lib/framework/tables";
import { getT } from "@/lib/i18n/server";

// Framework versioning (BRD v2.1 §6.3, decision 7).
//  - save   · "Save draft" (Programme Admin / HR Head authoring): records a draft checkpoint, logged.
//  - lock   · "Approve & lock" (HR Head only): refused while any flag is open ("Resolve the N
//             flagged items before locking.") or any competency still has placeholder statements.
//             Stamps approver name + role; AI-proposed skills count as confirmed by the owner.
//  - unlock · "Unlock & new version" (HR Head only, reason REQUIRED): the locked version stays in
//             history; a NEW draft version (next major) opens, carrying the reason; logged.
const schema = z.object({ action: z.enum(["save", "lock", "unlock"]).optional().default("lock"), note: z.string().optional(), reason: z.string().optional() });

export async function POST(req: Request) {
  const t = await getT();
  return handle(async () => {
    const user = await requireApiUser();
    const body = schema.safeParse(await req.json().catch(() => ({})));
    const action = body.success ? body.data.action : "lock";
    const note = body.success ? body.data.note?.trim() || undefined : undefined;
    if (action === "save") assertCan(user, "framework.authoring", "E");
    else assertCan(user, "framework.lock", "A"); // HR Head only
    const org = await getActiveOrg();
    if (!org) return NextResponse.json({ error: t("Complete organisation setup first.") }, { status: 400 });
    const current = await prisma.frameworkVersion.findFirst({ where: { organisationId: org.id, current: true } });
    if (!current) return NextResponse.json({ error: t("No framework version yet — build the framework first.") }, { status: 409 });
    const roleLabel = ROLE_META[user.role].label;

    // --- Save draft
    if (action === "save") {
      if (current.status !== "draft") return NextResponse.json({ error: t("The framework is locked — nothing to save.") }, { status: 409 });
      if (note) await prisma.frameworkVersion.update({ where: { id: current.id }, data: { note } });
      await logActivity({ actor: user, category: "Framework", action: `Saved draft ${current.version}${note ? ` — ${note}` : ""}`, entityType: "FrameworkVersion", entityId: current.id });
      return NextResponse.json({ ok: true, version: current.version, status: "draft" });
    }

    // --- Unlock & new version
    if (action === "unlock") {
      const reason = (body.success ? body.data.reason : "")?.trim();
      if (!reason) return NextResponse.json({ error: t("A reason is required to unlock the framework.") }, { status: 400 });
      if (current.status !== "locked") return NextResponse.json({ error: t("The framework isn't locked.") }, { status: 409 });
      const version = nextMajor(current.version);
      await prisma.frameworkVersion.update({ where: { id: current.id }, data: { current: false } });
      const draft = await prisma.frameworkVersion.create({
        data: { organisationId: org.id, version, status: "draft", current: true, unlockReason: reason, note: `Opened from ${current.version} — ${reason}` },
      });
      await prisma.organisation.update({ where: { id: org.id }, data: { frameworkVersion: "draft" } });
      await logActivity({
        actor: user, category: "Framework", action: `Unlocked framework ${current.version} — new draft ${version} opened`,
        entityType: "FrameworkVersion", entityId: draft.id, reason,
        before: { version: current.version, status: "locked" }, after: { version, status: "draft" },
      });
      await notify({ event: "framework.unlocked", title: `Framework ${current.version} unlocked — draft ${version} opened`, recipientRoles: ["PROGRAM_ADMIN", "DEPT_HEAD"], body: `Reason: ${reason}. The new draft must be approved and locked again.`, link: "framework" });
      return NextResponse.json({ ok: true, version, status: "draft" });
    }

    // --- Approve & lock
    if (current.status === "locked") return NextResponse.json({ error: t("Framework is already locked.") }, { status: 409 });
    const open = await prisma.flagQueueItem.count({ where: { organisationId: org.id, status: "open" } });
    if (open > 0) return NextResponse.json({ error: t("Resolve the {open} flagged items before locking.", { open }) }, { status: 409 });
    const placeholders = await prisma.competency.count({ where: { organisationId: org.id, retired: false, statements: { some: { placeholder: true } } } });
    if (placeholders > 0) return NextResponse.json({ error: placeholders === 1 ? t("Complete the placeholder behavioural statements for 1 competency before locking.") : t("Complete the placeholder behavioural statements for {placeholders} competencies before locking.", { placeholders }) }, { status: 409 });
    const skills = await prisma.skill.count({ where: { organisationId: org.id, retired: false } });
    if (skills === 0) return NextResponse.json({ error: t("The framework has no skills yet. Build it from the imports or add skills first.") }, { status: 409 });

    await prisma.frameworkVersion.update({
      where: { id: current.id },
      data: { status: "locked", lockedByName: user.name, lockedByRole: roleLabel, lockedAt: new Date(), note: note ?? current.note },
    });
    await prisma.organisation.update({ where: { id: org.id }, data: { frameworkVersion: current.version } });
    // Owner confirmation of AI-proposed skills (governance KPI "skills confirmed of proposed").
    const pending = await prisma.skill.findMany({ where: { organisationId: org.id, retired: false, proposedByAi: true, confirmed: false }, select: { id: true, provenanceJson: true } });
    for (const s of pending) {
      await prisma.skill.update({ where: { id: s.id }, data: { confirmed: true, provenanceJson: JSON.stringify({ ...readProvenance(s.provenanceJson), confirmedBy: `${user.name} · ${roleLabel}` }) } });
    }
    await logActivity({
      actor: user, category: "Framework", action: `Approved & locked framework ${current.version}`,
      entityType: "FrameworkVersion", entityId: current.id, before: { status: "draft" }, after: { status: "locked", version: current.version },
    });
    await notify({ event: "framework.locked", title: `Framework ${current.version} approved and locked`, recipientRoles: ["PROGRAM_ADMIN", "DEPT_HEAD"], body: "The reference spine is locked. The survey can now be built.", link: "survey" });
    return NextResponse.json({ ok: true, version: current.version, status: "locked" });
  });
}

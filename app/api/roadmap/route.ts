import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db/prisma";
import { requireApiUser, handle } from "@/lib/api";
import { assertFullPlan } from "@/lib/plan";
import { assertCan, ForbiddenError } from "@/lib/auth/scope";
import { getActiveOrg } from "@/lib/org";
import { logActivity } from "@/lib/activity";
import { notify } from "@/lib/notify";
import { ROLE_META } from "@/lib/constants";
import { QUARTER_KEYS, computeRoadmap, loadRoadmapPlan, parseConstraints, validateConstraints, roadmapVersionLabel } from "@/lib/analysis/roadmap";
import { generateDraftCalendar } from "@/lib/analysis/calendar";
import { isHrAuthority } from "@/lib/auth/rbac";
import { getT } from "@/lib/i18n/server";
import { tx } from "@/lib/i18n/config";

// Roadmap lifecycle (BRD v2.1 §6.11): Draft → Constrained → Approved & locked.
//  move / reset        — adjust quarters (Programme Admin / HR Head) while not locked
//  constraints         — apply the constraints panel → status "constrained"
//  approve             — HR Head approves & locks (version shown; bumps after an unlock)
//  unlock              — HR Head only, reason required → back to Draft (decision 7)
//  sendToCalendar      — only once locked; generates the draft calendar from the locked roadmap
const blackout = z.object({ label: z.string().max(120), start: z.string(), end: z.string() });
const schema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("move"), programmeId: z.string().min(1), quarter: z.enum(QUARTER_KEYS) }),
  z.object({ action: z.literal("reset") }),
  z.object({
    action: z.literal("constraints"),
    cycleStart: z.string(), cycleEnd: z.string(),
    blackouts: z.array(blackout).max(50),
    trainerFrom: z.string().nullable().optional(),
    phasing: z.enum(["even", "front", "back"]),
    capacity: z.coerce.number().int().min(1).max(1_000_000),
    maxPerQuarter: z.coerce.number().int().min(1).max(100),
  }),
  z.object({ action: z.literal("approve") }),
  z.object({ action: z.literal("unlock"), reason: z.string().trim().min(1, tx("A reason is required to unlock the roadmap.")).max(1000) }),
  z.object({ action: z.literal("sendToCalendar") }),
]);

const err = (message: string, status = 409) => NextResponse.json({ error: message }, { status });

export async function POST(req: Request) {
  const t = await getT();
  return handle(async () => {
    const user = await requireApiUser();
    await assertFullPlan(); // Free trial stops after Consolidation
    assertCan(user, "roadmap.create", "E");
    const org = await getActiveOrg();
    if (!org) return err(t("No cycle."), 400);
    const parsed = schema.safeParse(await req.json().catch(() => ({})));
    if (!parsed.success) return err(t(parsed.error.issues[0]?.message || "Invalid request."), 400);
    const body = parsed.data;

    const { plan, status, constraints, defaults, sentFromTni } = await loadRoadmapPlan(org.id);
    const locked = status === "locked";
    const hrOnly = (message: string) => { if (!isHrAuthority(user.role)) throw new ForbiddenError(message); };

    switch (body.action) {
      case "reset": {
        if (locked) return err(t("The roadmap is approved & locked — unlock it to re-sequence."));
        const r = await prisma.tniProgramme.updateMany({ where: { organisationId: org.id, quarterOverride: { not: null } }, data: { quarterOverride: null } });
        await logActivity({ actor: user, category: "Roadmap", action: `Reset the roadmap to the auto-sequence (${r.count} moved programme${r.count === 1 ? "" : "s"})`, entityType: "Roadmap", entityId: org.id });
        return NextResponse.json({ ok: true });
      }
      case "move": {
        if (locked) return err(t("The roadmap is approved & locked — unlock it to re-sequence."));
        const prog = await prisma.tniProgramme.findFirst({ where: { id: body.programmeId, organisationId: org.id } });
        if (!prog) return err(t("Programme not found."), 404);
        const rm = await computeRoadmap(org.id);
        const q = rm.quarters.find((x) => x.key === body.quarter);
        if (q?.blocked) return err(t("{key} is blocked ({reason}) — programmes cannot be placed in it.", { key: q.key, reason: q.reason }));
        const from = rm.quarters.find((x) => x.progs.some((p) => p.id === prog.id))?.key ?? null;
        await prisma.tniProgramme.update({ where: { id: prog.id }, data: { quarterOverride: body.quarter } });
        await logActivity({ actor: user, category: "Roadmap", action: `Moved "${prog.name}" to ${body.quarter}`, entityType: "TniProgramme", entityId: prog.id, before: { quarter: from }, after: { quarter: body.quarter } });
        return NextResponse.json({ ok: true });
      }
      case "constraints": {
        if (locked) return err(t("The roadmap is approved & locked — unlock it to change its constraints."));
        const next = parseConstraints(JSON.stringify({ ...body, trainerFrom: body.trainerFrom || null }), defaults);
        if (body.blackouts.some((b) => !b.start || !b.end)) return err(t("Every blackout window needs a start and end date."), 400);
        const v = validateConstraints(next, t);
        if (v) return err(v, 400);
        await prisma.roadmapPlan.upsert({
          where: { organisationId: org.id },
          update: { constraintsJson: JSON.stringify(next), status: "constrained" },
          create: { organisationId: org.id, constraintsJson: JSON.stringify(next), status: "constrained" },
        });
        await logActivity({ actor: user, category: "Roadmap", action: `Applied roadmap constraints (${next.blackouts.length} blackout window${next.blackouts.length === 1 ? "" : "s"}, capacity ${next.capacity}/quarter, max ${next.maxPerQuarter} programmes/quarter, ${next.phasing} phasing)`, entityType: "RoadmapPlan", entityId: org.id, before: plan?.constraintsJson ? constraints : null, after: next });
        return NextResponse.json({ ok: true });
      }
      case "approve": {
        hrOnly(tx("Only the HR Head may approve & lock the roadmap."));
        if (!sentFromTni) return err(t("The TNI has not been sent to the roadmap yet."));
        if (locked) return err(t("The roadmap is already approved & locked."));
        if (status !== "constrained") return err(t("Apply the constraints before approving the roadmap."));
        // An unlock since the last lock (unlockReason set) means the next lock is a new version.
        const version = plan?.unlockReason ? plan.version + 1 : plan?.version ?? 1;
        const lockedByName = `${user.name} · ${ROLE_META[user.role].label}`;
        await prisma.roadmapPlan.update({ where: { organisationId: org.id }, data: { status: "locked", version, lockedByName, lockedAt: new Date(), unlockReason: null } });
        await logActivity({ actor: user, category: "Roadmap", action: `Approved & locked the roadmap (${roadmapVersionLabel(version)})`, entityType: "RoadmapPlan", entityId: org.id, before: { status }, after: { status: "locked", version: roadmapVersionLabel(version) } });
        return NextResponse.json({ ok: true });
      }
      case "unlock": {
        hrOnly(tx("Only the HR Head may unlock the roadmap."));
        if (!locked) return err(t("The roadmap is not locked."));
        await prisma.roadmapPlan.update({ where: { organisationId: org.id }, data: { status: "draft", unlockReason: body.reason, lockedByName: null, lockedAt: null, sentToCalendarAt: null } });
        await logActivity({ actor: user, category: "Roadmap", action: `Unlocked the roadmap (${roadmapVersionLabel(plan!.version)}) — returned to Draft`, entityType: "RoadmapPlan", entityId: org.id, before: { status: "locked" }, after: { status: "draft" }, reason: body.reason });
        await notify({ event: "roadmap.unlocked", title: tx("Roadmap re-opened for revision"), body: `${user.name} unlocked the roadmap: ${body.reason}`, recipientRoles: ["PROGRAM_ADMIN"], link: "roadmap" });
        return NextResponse.json({ ok: true });
      }
      case "sendToCalendar": {
        if (!locked) return err(t("Send to calendar is available only after the HR Head approves & locks the roadmap."));
        const cal = await prisma.calendarPlan.findUnique({ where: { organisationId: org.id }, select: { status: true } });
        if (cal?.status === "locked") return err(t("The training calendar is approved & locked — the HR Head must unlock it before the roadmap can be re-sent."));
        const n = await generateDraftCalendar(org.id);
        await prisma.roadmapPlan.update({ where: { organisationId: org.id }, data: { sentToCalendarAt: new Date() } });
        await logActivity({ actor: user, category: "Roadmap", action: "Roadmap sent to calendar", entityType: "RoadmapPlan", entityId: org.id, after: { sessions: n, version: roadmapVersionLabel(plan!.version) } });
        await notify({ event: "roadmap.sent_to_calendar", title: tx("Roadmap sent to calendar"), body: `The approved roadmap (${roadmapVersionLabel(plan!.version)}) generated a draft training calendar with ${n} session${n === 1 ? "" : "s"}.`, recipientRoles: ["PROGRAM_ADMIN", "DEPT_HEAD"], link: "calendar" });
        return NextResponse.json({ ok: true, sessions: n });
      }
    }
  });
}

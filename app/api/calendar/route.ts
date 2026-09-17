import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db/prisma";
import { requireApiUser, handle } from "@/lib/api";
import { assertCan } from "@/lib/auth/scope";
import { getActiveOrg } from "@/lib/org";
import { generateDraftCalendar } from "@/lib/analysis/calendar";
import { logActivity } from "@/lib/activity";
import { notify } from "@/lib/notify";
import { ROLE_META } from "@/lib/constants";

const schema = z.object({ action: z.string() }).passthrough();

async function requireDraft(organisationId: string) {
  const plan = await prisma.calendarPlan.findUnique({ where: { organisationId } });
  if (plan?.status === "locked") throw Object.assign(new Error("The calendar is locked. Unlock it to make changes."), { httpStatus: 409 });
  return plan;
}

export async function POST(req: Request) {
  return handle(async () => {
    const user = await requireApiUser();
    const org = await getActiveOrg();
    if (!org) return NextResponse.json({ error: "No cycle." }, { status: 400 });
    const p = schema.parse(await req.json()) as Record<string, unknown>;
    const action = p.action as string;
    const S = (k: string) => (typeof p[k] === "string" ? (p[k] as string) : "");

    try {
      switch (action) {
        case "generate": {
          assertCan(user, "calendar.modify", "F");
          await requireDraft(org.id);
          const n = await generateDraftCalendar(org.id);
          await logActivity({ actor: user, category: "Calendar", action: `Generated draft calendar (${n} sessions)`, entityType: "CalendarPlan", entityId: org.id });
          return NextResponse.json({ ok: true, sessions: n });
        }
        case "constraints": {
          assertCan(user, "calendar.modify", "F");
          await requireDraft(org.id);
          const blackouts = Array.isArray(p.blackouts) ? p.blackouts : [];
          await prisma.calendarPlan.upsert({ where: { organisationId: org.id }, update: { blackoutsJson: JSON.stringify(blackouts), constraintsDone: true }, create: { organisationId: org.id, blackoutsJson: JSON.stringify(blackouts), constraintsDone: true } });
          await generateDraftCalendar(org.id); // re-flow around blackouts
          await logActivity({ actor: user, category: "Calendar", action: "Saved calendar constraints and re-flowed the draft", entityType: "CalendarPlan", entityId: org.id });
          return NextResponse.json({ ok: true });
        }
        case "modifyEvent": {
          assertCan(user, "calendar.modify", "E");
          await requireDraft(org.id);
          const data: Record<string, unknown> = {};
          if (S("start")) data.startDate = new Date(S("start"));
          if (S("end")) data.endDate = new Date(S("end"));
          if (p.headcount != null && p.headcount !== "") data.headcount = Number(p.headcount);
          if (S("facilitator")) data.facilitator = S("facilitator");
          if (S("location")) data.location = S("location");
          if (S("deliveryMode")) data.deliveryMode = S("deliveryMode");
          await prisma.calendarEvent.update({ where: { id: S("eventId") }, data });
          return NextResponse.json({ ok: true });
        }
        case "statusEvent": {
          assertCan(user, "calendar.modify", "F");
          await requireDraft(org.id);
          const status = S("status");
          if (!["Scheduled", "Suspended", "Cancelled"].includes(status)) return NextResponse.json({ error: "Bad status" }, { status: 400 });
          const ev = await prisma.calendarEvent.update({ where: { id: S("eventId") }, data: { status } });
          await logActivity({ actor: user, category: "Calendar", action: `Session "${ev.name}" → ${status}`, entityType: "CalendarEvent", entityId: ev.id });
          return NextResponse.json({ ok: true });
        }
        case "lock": {
          assertCan(user, "calendar.lock", "A"); // HR Head
          const plan = await prisma.calendarPlan.findUnique({ where: { organisationId: org.id } });
          if (!plan) return NextResponse.json({ error: "Generate the calendar first." }, { status: 409 });
          if (!plan.constraintsDone) return NextResponse.json({ error: "Complete the constraints step before locking (BRD §11.5)." }, { status: 409 });
          if (plan.status === "locked") return NextResponse.json({ error: "Already locked." }, { status: 409 });
          await prisma.calendarPlan.update({ where: { organisationId: org.id }, data: { status: "locked", lockedByName: user.name + " · " + ROLE_META[user.role].label, lockedAt: new Date() } });
          await logActivity({ actor: user, category: "Calendar", action: "Approved & locked the training calendar", entityType: "CalendarPlan", entityId: org.id });
          await notify({ event: "calendar.locked", title: "Training calendar approved and locked", recipientRoles: ["PROGRAM_ADMIN", "DEPT_HEAD", "HR_HEAD"] });
          return NextResponse.json({ ok: true });
        }
        case "unlock": {
          assertCan(user, "calendar.lock", "A");
          await prisma.calendarPlan.update({ where: { organisationId: org.id }, data: { status: "draft" } });
          await logActivity({ actor: user, category: "Calendar", action: "Unlocked the training calendar", entityType: "CalendarPlan", entityId: org.id });
          return NextResponse.json({ ok: true });
        }
        default:
          return NextResponse.json({ error: "Unknown action" }, { status: 400 });
      }
    } catch (e) {
      const err = e as { message: string; httpStatus?: number };
      if (err.httpStatus) return NextResponse.json({ error: err.message }, { status: err.httpStatus });
      throw e;
    }
  });
}

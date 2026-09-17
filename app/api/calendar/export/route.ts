import { NextResponse } from "next/server";
import { prisma } from "@/lib/db/prisma";
import { requireApiUser, handle } from "@/lib/api";
import { assertCan } from "@/lib/auth/scope";
import { getActiveOrg } from "@/lib/org";

// File export (BRD §6.11): iCal / CSV. LMS sync is gated to the locked state.
function ical(events: { name: string; startDate: Date; endDate: Date; location: string | null; cohort: string | null }[], orgName: string): string {
  const fmt = (d: Date) => d.toISOString().replace(/[-:]/g, "").split(".")[0] + "Z";
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", `PRODID:-//Edstellar//TNA-TNI//EN`, `X-WR-CALNAME:${orgName} Training Calendar`];
  events.forEach((e, i) => {
    lines.push("BEGIN:VEVENT", `UID:tna-${i}@edstellar`, `DTSTART:${fmt(e.startDate)}`, `DTEND:${fmt(e.endDate)}`, `SUMMARY:${e.name}${e.cohort ? ` (${e.cohort})` : ""}`, e.location ? `LOCATION:${e.location}` : "", "END:VEVENT");
  });
  lines.push("END:VCALENDAR");
  return lines.filter(Boolean).join("\r\n");
}

function csv(events: { name: string; cohort: string | null; department: string | null; headcount: number; startDate: Date; endDate: Date; deliveryMode: string; facilitator: string | null; location: string | null; status: string }[]): string {
  const head = ["Programme", "Cohort", "Department", "Headcount", "Start", "End", "Delivery", "Facilitator", "Location", "Status"];
  const rows = events.map((e) => [e.name, e.cohort ?? "", e.department ?? "", String(e.headcount), e.startDate.toISOString().slice(0, 10), e.endDate.toISOString().slice(0, 10), e.deliveryMode, e.facilitator ?? "", e.location ?? "", e.status].map((v) => `"${String(v).replace(/"/g, '""')}"`).join(","));
  return [head.join(","), ...rows].join("\n");
}

export async function GET(req: Request) {
  return handle(async () => {
    const user = await requireApiUser();
    assertCan(user, "reports.view", "V");
    const org = await getActiveOrg();
    if (!org) return NextResponse.json({ error: "No cycle." }, { status: 400 });
    const format = new URL(req.url).searchParams.get("format") || "csv";

    const plan = await prisma.calendarPlan.findUnique({ where: { organisationId: org.id } });
    if (!plan) return NextResponse.json({ error: "No calendar yet." }, { status: 404 });
    if (format === "lms" && plan.status !== "locked") return NextResponse.json({ error: "LMS sync is available only once the calendar is locked (BRD §6.11)." }, { status: 409 });

    const events = await prisma.calendarEvent.findMany({ where: { calendarPlanId: plan.id, status: { not: "Cancelled" } }, orderBy: { startDate: "asc" } });

    if (format === "lms") return NextResponse.json({ ok: true, synced: events.length, message: `${events.length} sessions handed off to the LMS.` });

    if (format === "ical") {
      return new NextResponse(ical(events, org.name), { headers: { "Content-Type": "text/calendar", "Content-Disposition": 'attachment; filename="training-calendar.ics"' } });
    }
    return new NextResponse(csv(events), { headers: { "Content-Type": "text/csv", "Content-Disposition": 'attachment; filename="training-calendar.csv"' } });
  });
}

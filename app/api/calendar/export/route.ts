import { NextResponse } from "next/server";
import { prisma } from "@/lib/db/prisma";
import { requireApiUser, handle } from "@/lib/api";
import { assertFullPlan } from "@/lib/plan";
import { assertCan } from "@/lib/auth/scope";
import { getActiveOrg } from "@/lib/org";
import { toCsv, toXlsx, XLSX_MIME, type Cell } from "@/lib/export";
import { getT } from "@/lib/i18n/server";
import { tx, type TFn } from "@/lib/i18n/config";

// File export (BRD v2.1 §6.11): PDF printable schedule (print-styled HTML the browser saves as PDF),
// iCal .ics and Excel .xlsx (plus CSV). Available in any state; Draft exports are marked "Review copy".
// Scheduled sessions only — suspended and cancelled sessions are excluded. LMS sync lives in
// POST /api/calendar (lmsPreview / lmsSync) and is gated to the locked state.
type Ev = { id: string; name: string; cohort: string | null; cohortIndex: number | null; quarter: string | null; intervention: string | null; department: string | null; headcount: number; deliveryMode: string; startDate: Date; endDate: Date; facilitator: string | null; location: string | null; criticality: string };
const REVIEW = tx("Review copy");
const d10 = (d: Date) => d.toISOString().slice(0, 10);
const icsEsc = (s: string) => s.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
const htmlEsc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

function ical(events: Ev[], orgName: string, draft: boolean, t: TFn): string {
  const ymd = (d: Date) => d10(d).replace(/-/g, "");
  const stamp = new Date().toISOString().replace(/[-:]/g, "").split(".")[0] + "Z";
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Edstellar//TNA-TNI//EN", "CALSCALE:GREGORIAN", `X-WR-CALNAME:${icsEsc(draft ? t("{org} Training Calendar ({review})", { org: orgName, review: t(REVIEW) }) : t("{org} Training Calendar", { org: orgName }))}`];
  for (const e of events) {
    const end = new Date(e.endDate.getTime() + 86_400_000); // all-day DTEND is exclusive
    lines.push(
      "BEGIN:VEVENT", `UID:${e.id}@edstellar-tna`, `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${ymd(e.startDate)}`, `DTEND;VALUE=DATE:${ymd(end)}`,
      `SUMMARY:${icsEsc(`${draft ? `[${t(REVIEW)}] ` : ""}${e.name}${e.cohort ? ` (${e.cohort})` : ""}`)}`,
      `DESCRIPTION:${icsEsc(t("{intervention} · {n} participants · Facilitator: {facilitator} · {quarter}", { intervention: e.intervention ?? e.deliveryMode, n: e.headcount, facilitator: e.facilitator ?? t("To be assigned"), quarter: e.quarter ?? "" }))}`,
      `LOCATION:${icsEsc(e.location ?? t("Site TBC"))}`, "END:VEVENT",
    );
  }
  lines.push("END:VCALENDAR");
  return lines.join("\r\n");
}

const HEAD = [tx("Programme"), tx("Cohort"), tx("Quarter"), tx("Department"), tx("Intervention"), tx("Participants"), tx("Start"), tx("End"), tx("Delivery"), tx("Facilitator"), tx("Location"), tx("Criticality")];
const row = (e: Ev, t: TFn): Cell[] => [e.name, e.cohort ?? "", e.quarter ?? "", e.department ?? "", e.intervention ?? "", e.headcount, d10(e.startDate), d10(e.endDate), t(e.deliveryMode), e.facilitator ?? t("To be assigned"), e.location ?? t("Site TBC"), t(e.criticality)];

function printable(events: Ev[], orgName: string, draft: boolean, version: string, lockLine: string, t: TFn): string {
  const rows = events.map((e) => `<tr>${row(e, t).map((c) => `<td>${htmlEsc(String(c ?? ""))}</td>`).join("")}</tr>`).join("");
  const people = events.reduce((a, e) => a + e.headcount, 0);
  return `<!doctype html><html><head><meta charset="utf-8"><title>${htmlEsc(draft ? t("{org} — Training Calendar ({review})", { org: orgName, review: t(REVIEW) }) : t("{org} — Training Calendar", { org: orgName }))}</title>
<style>
  @page { size: A4 landscape; margin: 14mm; }
  body { font-family: -apple-system, "Segoe UI", Roboto, Arial, sans-serif; color: #14201c; font-size: 11px; margin: 24px; }
  h1 { font-size: 20px; margin: 0 0 4px; } .meta { color: #5d6b66; margin-bottom: 14px; }
  .review { display: inline-block; border: 2px solid #b4472e; color: #b4472e; font-weight: 700; padding: 4px 10px; border-radius: 6px; letter-spacing: .04em; text-transform: uppercase; margin-bottom: 10px; }
  table { width: 100%; border-collapse: collapse; } th, td { text-align: left; padding: 5px 6px; border-bottom: 1px solid #dfe5e2; vertical-align: top; }
  th { background: #f2f5f3; font-size: 10px; text-transform: uppercase; color: #5d6b66; } tr { page-break-inside: avoid; }
  .noprint { margin-bottom: 14px; } @media print { .noprint { display: none; } body { margin: 0; } }
</style></head><body>
<div class="noprint"><button onclick="window.print()">${t("Print / Save as PDF")}</button></div>
${draft ? `<div class="review">${t("{review} — draft calendar, not approved", { review: t(REVIEW) })}</div>` : ""}
<h1>${htmlEsc(t("{org} — Training Calendar", { org: orgName }))}</h1>
<div class="meta">${draft ? t("Draft") : `${htmlEsc(t("Approved & locked"))} · ${htmlEsc(lockLine)}`} · ${htmlEsc(version)} · ${htmlEsc(t("{n} scheduled sessions · {people} participants · generated {date}", { n: events.length, people, date: d10(new Date()) }))}</div>
<table><thead><tr>${HEAD.map((h) => `<th>${htmlEsc(t(h))}</th>`).join("")}</tr></thead><tbody>${rows || `<tr><td colspan="${HEAD.length}">${htmlEsc(t("No scheduled sessions."))}</td></tr>`}</tbody></table>
<script>window.addEventListener("load",function(){setTimeout(function(){window.print()},300)})</script>
</body></html>`;
}

export async function GET(req: Request) {
  const t = await getT();
  return handle(async () => {
    const user = await requireApiUser();
    await assertFullPlan(); // Free trial stops after Consolidation
    assertCan(user, "reports.view", "V");
    const org = await getActiveOrg();
    if (!org) return NextResponse.json({ error: t("No cycle.") }, { status: 400 });
    const format = new URL(req.url).searchParams.get("format") || "xlsx";

    const plan = await prisma.calendarPlan.findUnique({ where: { organisationId: org.id } });
    if (!plan) return NextResponse.json({ error: t("No calendar yet.") }, { status: 404 });
    const draft = plan.status !== "locked";
    const events: Ev[] = await prisma.calendarEvent.findMany({ where: { calendarPlanId: plan.id, status: "Scheduled" }, orderBy: [{ startDate: "asc" }, { cohortIndex: "asc" }] });
    const base = `training-calendar-${plan.version}${draft ? "-review-copy" : ""}`;
    const attach = (name: string) => `attachment; filename="${name}"`;

    if (format === "ical" || format === "ics") {
      return new NextResponse(ical(events, org.name, draft, t), { headers: { "Content-Type": "text/calendar; charset=utf-8", "Content-Disposition": attach(`${base}.ics`) } });
    }
    if (format === "pdf") {
      const lockLine = `${plan.lockedByName ?? ""}${plan.lockedAt ? " · " + d10(plan.lockedAt) : ""}`;
      return new NextResponse(printable(events, org.name, draft, plan.version, lockLine, t), { headers: { "Content-Type": "text/html; charset=utf-8" } });
    }
    const title: Cell[][] = draft ? [[t("{review} — draft training calendar ({version}), not approved", { review: t(REVIEW), version: plan.version })], []] : [];
    const rows: Cell[][] = [...title, HEAD.map((h) => t(h)), ...events.map((e) => row(e, t))];
    if (format === "csv") {
      return new NextResponse(toCsv(rows), { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": attach(`${base}.csv`) } });
    }
    const bytes = toXlsx(rows, draft ? t(REVIEW) : t("Training calendar"));
    return new NextResponse(Buffer.from(bytes), { headers: { "Content-Type": XLSX_MIME, "Content-Disposition": attach(`${base}.xlsx`) } });
  });
}

import { NextResponse } from "next/server";
import { requireApiUser, handle } from "@/lib/api";
import { assertCan } from "@/lib/auth/scope";
import { getActiveOrg } from "@/lib/org";
import { currentSurvey } from "@/lib/survey/cycle";
import { sendReminderNow } from "@/lib/jobs/reminders";

// On-demand survey reminder (BRD §6.4, v2.1): the Programme Admin can nudge non-completers and
// their managers in addition to the scheduled reminders. Logged in the Activity Log.
export async function POST() {
  return handle(async () => {
    const user = await requireApiUser();
    assertCan(user, "survey.configure", "F");
    const org = await getActiveOrg();
    if (!org) return NextResponse.json({ error: "Complete setup first." }, { status: 400 });
    const survey = await currentSurvey(org.id);
    if (!survey) return NextResponse.json({ error: "The survey is not deployed yet." }, { status: 409 });
    const r = await sendReminderNow(survey, user);
    if (!r.sent) return NextResponse.json({ error: r.reason }, { status: 409 });
    return NextResponse.json({ ok: true, ...r });
  });
}

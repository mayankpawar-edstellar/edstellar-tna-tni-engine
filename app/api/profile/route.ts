import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db/prisma";
import { requireApiUser, handle } from "@/lib/api";
import { getActiveOrg } from "@/lib/org";
import { loadImportContext } from "@/lib/sanitise/context";
import { findOwnEmployee, NO_MANAGER } from "@/lib/profile";
import { logActivity } from "@/lib/activity";
import { homeForRole } from "@/lib/constants";
import { isFullAccess } from "@/lib/auth/rbac";
import { getT } from "@/lib/i18n/server";

// Save the first-sign-in profile onto the user's Employee record (creating it when the person is
// not on the employee master yet) and mark the profile complete. Every Required field of the
// organisation's employee-master format must be present.
const schema = z.object({ values: z.record(z.string(), z.union([z.string(), z.boolean(), z.number(), z.null()])) });
const CORE_TEXT = ["department", "businessUnit", "jobRole", "location", "team", "employmentType"] as const;

export async function POST(req: Request) {
  const t = await getT();
  return handle(async () => {
    const user = await requireApiUser({ allowIncompleteProfile: true });
    if (user.isPlatformStaff) return NextResponse.json({ error: t("Edstellar staff don't have a profile here.") }, { status: 400 });
    const org = await getActiveOrg();
    if (!org) return NextResponse.json({ error: t("Your organisation isn't set up yet.") }, { status: 400 });
    const parsed = schema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: t("Invalid profile.") }, { status: 400 });
    const raw = parsed.data.values;
    const val = (k: string) => { const x = raw[k]; return typeof x === "string" ? x.trim().slice(0, 500) : typeof x === "number" ? String(x) : ""; };

    const ctx = await loadImportContext(org);
    const missing = ctx.fields
      .filter((f) => f.req === "Required")
      .filter((f) => (f.key === "consent" ? raw.consent !== true : f.key === "workEmail" ? false : !val(f.key)))
      .map((f) => f.key);
    if (missing.length) {
      const labels = missing.map((k) => ctx.fields.find((f) => f.key === k)?.label ?? k);
      return NextResponse.json({ error: t("Please fill: {labels}.", { labels: labels.join(", ") }), missing }, { status: 400 });
    }
    if (ctx.bands.length && val("jobLevel") && !ctx.bands.some((b) => b.code === val("jobLevel"))) {
      return NextResponse.json({ error: t("Pick your job level from the list."), missing: ["jobLevel"] }, { status: 400 });
    }
    const days = val("availableTrainingDays");
    if (days && (!/^\d+$/.test(days) || Number(days) > 365)) return NextResponse.json({ error: t("Available training days must be a whole number."), missing: ["availableTrainingDays"] }, { status: 400 });

    // Which Employee record is this person?
    let emp = await findOwnEmployee(user, org.id);
    if (!emp) {
      const code = val("employeeCode");
      if (!code) return NextResponse.json({ error: t("Employee ID is required."), missing: ["employeeCode"] }, { status: 400 });
      const byCode = await prisma.employee.findUnique({
        where: { organisationId_employeeCode: { organisationId: org.id, employeeCode: code } },
        select: { id: true, workEmail: true, user: { select: { id: true } } },
      });
      if (byCode) {
        const sameEmail = !byCode.workEmail || byCode.workEmail.toLowerCase() === user.email.toLowerCase();
        if (byCode.user || !sameEmail) return NextResponse.json({ error: t("That Employee ID belongs to someone else on the employee master. Check it with your administrator."), missing: ["employeeCode"] }, { status: 409 });
        emp = await findOwnEmployee({ ...user, employeeId: byCode.id }, org.id);
      }
    }

    const resolveManager = async (k: "manager" | "secondaryManager"): Promise<string | null | "bad"> => {
      const id = val(k);
      if (!id || id === NO_MANAGER) return null;
      if (emp && id === emp.id) return "bad";
      const m = await prisma.employee.findFirst({ where: { id, organisationId: org.id }, select: { id: true } });
      return m ? m.id : "bad";
    };
    const managerId = await resolveManager("manager");
    const secondaryManagerId = await resolveManager("secondaryManager");
    if (managerId === "bad" || secondaryManagerId === "bad") return NextResponse.json({ error: t("Pick your manager from the list."), missing: ["manager"] }, { status: 400 });

    let ext: Record<string, unknown> = {};
    try { ext = emp?.extendedJson ? JSON.parse(emp.extendedJson) : {}; } catch { ext = {}; }
    for (const f of ctx.fields.filter((x) => x.key.startsWith("x:"))) {
      const x = val(f.key);
      if (x) ext[f.key.slice(2)] = x; else delete ext[f.key.slice(2)];
    }
    const fullName = val("fullName") || user.name;
    const data = {
      fullName, workEmail: user.email,
      ...Object.fromEntries(CORE_TEXT.map((k) => [k, val(k) || null])),
      jobLevel: val("jobLevel") || null,
      managerId, secondaryManagerId,
      consent: raw.consent === true,
      availableTrainingDays: days ? Number(days) : null,
      extendedJson: Object.keys(ext).length ? JSON.stringify(ext) : null,
      // Every Required value was supplied above, so no open import flags remain on this record.
      issuesJson: null, excludedFromAssessment: false, active: true,
    };

    const saved = emp
      ? await prisma.employee.update({ where: { id: emp.id }, data })
      : await prisma.employee.create({ data: { ...data, organisationId: org.id, employeeCode: val("employeeCode") } });
    const wasComplete = user.profileComplete;
    await prisma.user.update({ where: { id: user.id }, data: { employeeId: saved.id, name: fullName, profileCompletedAt: new Date() } });
    if (!emp) {
      const activeCount = await prisma.employee.count({ where: { organisationId: org.id, active: true } });
      await prisma.organisation.update({ where: { id: org.id }, data: { headcount: activeCount } });
    }
    await logActivity({
      actor: { ...user, name: fullName, employeeId: saved.id }, category: "Access",
      action: wasComplete ? "Updated own profile" : `Completed first sign-in profile${emp ? "" : " (added to the employee master)"}`,
      entityType: "Employee", entityId: saved.id,
    });
    const redirect = wasComplete ? "/" + homeForRole(user.role) : isFullAccess(user.role) ? "/getting_started" : "/" + homeForRole(user.role);
    return NextResponse.json({ ok: true, redirect });
  });
}

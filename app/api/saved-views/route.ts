import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db/prisma";
import { requireApiUser, handle } from "@/lib/api";
import { getActiveOrg } from "@/lib/org";
import { getT } from "@/lib/i18n/server";

// Saved views (BRD §7.5/§6.8): a named personal filter set on an analytical screen (Gap Analysis,
// dashboard matrices). Generic over `screen`; user-owned and org-scoped. Only the filter STATE is
// stored — reopening re-applies it to data the screen builds for the viewer's own scope, so a saved
// view can never widen what a user sees.
const SCREEN = z.string().regex(/^[a-z][a-z0-9_-]{0,39}$/);
const MAX_STATE = 20_000;

export async function GET(req: Request) {
  const t = await getT();
  return handle(async () => {
    const user = await requireApiUser();
    const org = await getActiveOrg();
    if (!org) return NextResponse.json({ views: [] });
    const screen = SCREEN.safeParse(new URL(req.url).searchParams.get("screen"));
    if (!screen.success) return NextResponse.json({ error: t("screen is required") }, { status: 400 });
    const rows = await prisma.savedView.findMany({ where: { organisationId: org.id, userId: user.id, screen: screen.data }, orderBy: { createdAt: "desc" } });
    return NextResponse.json({
      views: rows.map((v) => {
        let state: unknown = {};
        try { state = JSON.parse(v.stateJson); } catch { state = {}; }
        return { id: v.id, name: v.name, state, createdAt: v.createdAt };
      }),
    });
  });
}

const createSchema = z.object({ screen: SCREEN, name: z.string().trim().min(1).max(80), state: z.record(z.string(), z.unknown()) });

export async function POST(req: Request) {
  const t = await getT();
  return handle(async () => {
    const user = await requireApiUser();
    const org = await getActiveOrg();
    if (!org) return NextResponse.json({ error: t("No cycle.") }, { status: 400 });
    const parsed = createSchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: t("Give the view a name (up to 80 characters).") }, { status: 400 });
    const { screen, name, state } = parsed.data;
    const stateJson = JSON.stringify(state);
    if (stateJson.length > MAX_STATE) return NextResponse.json({ error: t("View state is too large.") }, { status: 400 });
    // Saving under an existing name replaces that view.
    const existing = await prisma.savedView.findFirst({ where: { organisationId: org.id, userId: user.id, screen, name } });
    const v = existing
      ? await prisma.savedView.update({ where: { id: existing.id }, data: { stateJson } })
      : await prisma.savedView.create({ data: { organisationId: org.id, userId: user.id, screen, name, stateJson } });
    return NextResponse.json({ view: { id: v.id, name: v.name, state, createdAt: v.createdAt }, replaced: !!existing });
  });
}

export async function DELETE(req: Request) {
  const t = await getT();
  return handle(async () => {
    const user = await requireApiUser();
    const org = await getActiveOrg();
    if (!org) return NextResponse.json({ error: t("No cycle.") }, { status: 400 });
    const id = new URL(req.url).searchParams.get("id") || "";
    const res = await prisma.savedView.deleteMany({ where: { id, organisationId: org.id, userId: user.id } });
    if (!res.count) return NextResponse.json({ error: t("View not found") }, { status: 404 });
    return NextResponse.json({ ok: true });
  });
}

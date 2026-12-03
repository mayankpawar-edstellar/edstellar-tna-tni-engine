import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth/session";
import { getT } from "@/lib/i18n/server";

// Edstellar staff leave an organisation workspace and return to the Edstellar portal.
export async function POST() {
  const t = await getT();
  const session = await getSession();
  if (!session.staff) return NextResponse.json({ error: t("Not signed in") }, { status: 401 });
  delete session.user;
  delete session.tenantId;
  await session.save();
  return NextResponse.json({ ok: true, redirect: "/edstellar" });
}

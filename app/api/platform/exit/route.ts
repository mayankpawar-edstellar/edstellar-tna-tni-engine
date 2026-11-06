import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth/session";

// Edstellar staff leave an organisation workspace and return to the Edstellar portal.
export async function POST() {
  const session = await getSession();
  if (!session.staff) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  delete session.user;
  delete session.tenantId;
  await session.save();
  return NextResponse.json({ ok: true, redirect: "/edstellar" });
}

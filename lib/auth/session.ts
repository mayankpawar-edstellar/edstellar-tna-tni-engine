// Session management via iron-session (sealed, encrypted cookie).
// Email/password + RBAC for the localhost single-cycle build; SSO/MFA are the documented
// production-scale target (BRD §10.3/§11.6) and swap in here later.
import "server-only";
import { getIronSession, type IronSession, type SessionOptions } from "iron-session";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import type { Role } from "@/lib/constants";
import { ROLE_META } from "@/lib/constants";

export interface SessionUser {
  id: string;
  email: string;
  name: string;
  role: Role;
  employeeId: string | null;
}

export interface AppSession {
  user?: SessionUser;
}

const secret = process.env.SESSION_SECRET;
if (!secret || secret.length < 32) {
  // Fail loud in dev if the secret is missing/short — iron-session requires >= 32 chars.
  // (Do not throw at import in a way that breaks the build; log instead.)
  console.warn(
    "[auth] SESSION_SECRET is missing or shorter than 32 chars. Set it in .env.local."
  );
}

export const sessionOptions: SessionOptions = {
  password: secret || "dev-insecure-secret-please-set-SESSION_SECRET-32+",
  cookieName: "tna_session",
  cookieOptions: {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    maxAge: 60 * 60 * 8, // 8h configurable session timeout (BRD §11.6)
  },
};

export async function getSession(): Promise<IronSession<AppSession>> {
  const cookieStore = await cookies();
  return getIronSession<AppSession>(cookieStore, sessionOptions);
}

/** Current user or null. */
export async function getCurrentUser(): Promise<SessionUser | null> {
  const session = await getSession();
  return session.user ?? null;
}

/** Current user or redirect to /login (for server components / pages). */
export async function requireUser(): Promise<SessionUser> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  return user;
}

/** The portal a user belongs to, from their role. */
export function portalFor(user: SessionUser) {
  return ROLE_META[user.role].portal;
}

// Session cookie configuration + shape. Kept free of Prisma imports so the tenant router
// (lib/db/prisma.ts) can read the session without a circular import.
import type { SessionOptions } from "iron-session";
import type { Role } from "@/lib/constants";

export interface SessionUser {
  id: string;
  email: string;
  name: string;
  role: Role;
  employeeId: string | null;
  /** First-sign-in profile filled (re-read from the DB on every request). */
  profileComplete?: boolean;
  /** Edstellar staff working inside an organisation's workspace. */
  isPlatformStaff?: boolean;
}

/** Edstellar staff identity (Edstellar portal). */
export interface StaffSession {
  id: string;
  email: string;
  name: string;
}

export interface AppSession {
  /** Organisation the signed-in user belongs to (or that Edstellar staff have opened). */
  tenantId?: string;
  user?: SessionUser;
  staff?: StaffSession;
}

const secret = process.env.SESSION_SECRET;
if (!secret || secret.length < 32) {
  console.warn("[auth] SESSION_SECRET is missing or shorter than 32 chars. Set it in .env.local.");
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

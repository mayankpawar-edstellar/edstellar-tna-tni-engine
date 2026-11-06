// Shared helpers for API route handlers: auth, error → HTTP translation.
import "server-only";
import { NextResponse } from "next/server";
import { getCurrentUser, getCurrentStaff, type SessionUser, type StaffSession } from "@/lib/auth/session";
import { NoTenantError } from "@/lib/db/prisma";
import { ForbiddenError } from "@/lib/auth/scope";
import { AiNotConfiguredError } from "@/lib/ai/provider";
import { AiStepManualError } from "@/lib/ai/governance";
import { HrisError } from "@/lib/hris/connectors";

export class UnauthorizedError extends Error {
  status = 401;
  constructor() {
    super("Not signed in");
    this.name = "UnauthorizedError";
  }
}

/**
 * Current user in an API route, or throw 401. getCurrentUser re-checks the user's status in the
 * DB on every request, so a Deactivated account is rejected immediately (BRD §11, v2.1), and it
 * warms the permission-override cache that `can()` / `assertCan()` consult.
 */
export async function requireApiUser(opts: { allowIncompleteProfile?: boolean } = {}): Promise<SessionUser> {
  const user = await getCurrentUser();
  if (!user) throw new UnauthorizedError();
  // Nothing else opens until the first-sign-in profile is complete.
  if (!user.profileComplete && !opts.allowIncompleteProfile) throw new ProfileIncompleteError();
  return user;
}

/** Edstellar staff in an API route, or throw 401. */
export async function requireApiStaff(): Promise<StaffSession> {
  const s = await getCurrentStaff();
  if (!s) throw new UnauthorizedError();
  return s;
}

export class ProfileIncompleteError extends Error {
  status = 403;
  constructor() {
    super("Complete your profile first.");
    this.name = "ProfileIncompleteError";
  }
}

/** Wrap a handler so typed errors become clean JSON responses. */
export async function handle(fn: () => Promise<Response>): Promise<Response> {
  try {
    return await fn();
  } catch (err) {
    if (err instanceof UnauthorizedError) return NextResponse.json({ error: err.message }, { status: 401 });
    if (err instanceof NoTenantError) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
    if (err instanceof ProfileIncompleteError) return NextResponse.json({ error: err.message, profileRequired: true }, { status: 403 });
    if (err instanceof ForbiddenError) return NextResponse.json({ error: err.message }, { status: 403 });
    if (err instanceof AiNotConfiguredError) return NextResponse.json({ error: err.message }, { status: 503 });
    if (err instanceof HrisError) return NextResponse.json({ error: err.message }, { status: err.status });
    if (err instanceof AiStepManualError) return NextResponse.json({ error: err.message, manual: true }, { status: 409 });
    console.error("[api] unhandled error", err);
    const message = err instanceof Error ? err.message : "Server error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

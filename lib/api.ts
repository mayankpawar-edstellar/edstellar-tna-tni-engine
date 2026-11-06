// Shared helpers for API route handlers: auth, error → HTTP translation.
import "server-only";
import { NextResponse } from "next/server";
import { getCurrentUser, type SessionUser } from "@/lib/auth/session";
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
export async function requireApiUser(): Promise<SessionUser> {
  const user = await getCurrentUser();
  if (!user) throw new UnauthorizedError();
  return user;
}

/** Wrap a handler so typed errors become clean JSON responses. */
export async function handle(fn: () => Promise<Response>): Promise<Response> {
  try {
    return await fn();
  } catch (err) {
    if (err instanceof UnauthorizedError) return NextResponse.json({ error: err.message }, { status: 401 });
    if (err instanceof ForbiddenError) return NextResponse.json({ error: err.message }, { status: 403 });
    if (err instanceof AiNotConfiguredError) return NextResponse.json({ error: err.message }, { status: 503 });
    if (err instanceof HrisError) return NextResponse.json({ error: err.message }, { status: err.status });
    if (err instanceof AiStepManualError) return NextResponse.json({ error: err.message, manual: true }, { status: 409 });
    console.error("[api] unhandled error", err);
    const message = err instanceof Error ? err.message : "Server error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

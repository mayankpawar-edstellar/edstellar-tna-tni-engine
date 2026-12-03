// Run work after the HTTP response is sent.
//
// On a long-running server (`next start`) a floating promise keeps running, but on serverless
// hosts (Vercel) the function is frozen once the response is returned, cutting the work off.
// Next's after() keeps the function alive until the callback settles (up to the route's
// maxDuration). Outside a request scope (scripts, CLI) after() throws, so fall back to a plain
// fire-and-forget promise.
import "server-only";
import { after } from "next/server";

export function runInBackground(task: () => Promise<unknown>, label = "background"): void {
  const safe = () => task().catch((e) => console.error(`[${label}] failed`, e));
  try {
    after(safe);
  } catch {
    void safe();
  }
}

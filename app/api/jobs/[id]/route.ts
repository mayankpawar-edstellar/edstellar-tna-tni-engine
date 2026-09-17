import { NextResponse } from "next/server";
import { requireApiUser, handle } from "@/lib/api";
import { getJob } from "@/lib/jobs/runner";

// Poll a background job's status/progress/result.
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    await requireApiUser();
    const { id } = await params;
    const job = await getJob(id);
    if (!job) return NextResponse.json({ error: "Job not found" }, { status: 404 });
    return NextResponse.json({
      id: job.id, type: job.type, status: job.status, progress: job.progress,
      result: job.resultJson ? JSON.parse(job.resultJson) : null, error: job.error,
    });
  });
}

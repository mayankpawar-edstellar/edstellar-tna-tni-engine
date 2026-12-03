import { NextResponse } from "next/server";
import { requireApiUser, handle } from "@/lib/api";
import { getJob } from "@/lib/jobs/runner";
import { getT } from "@/lib/i18n/server";

// Poll a background job's status/progress/result.
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const t = await getT();
  return handle(async () => {
    await requireApiUser();
    const { id } = await params;
    const job = await getJob(id);
    if (!job) return NextResponse.json({ error: t("Job not found") }, { status: 404 });
    return NextResponse.json({
      id: job.id, type: job.type, status: job.status, progress: job.progress,
      result: job.resultJson ? JSON.parse(job.resultJson) : null, error: job.error,
    });
  });
}

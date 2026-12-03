// In-process background-job runner (BRD §10.1: "In-process / route-based jobs; a Redis-backed
// queue is introduced only when production scale requires it"). Each job is tracked in the Job
// table so the UI can poll progress. Work runs async after the HTTP response returns.
import "server-only";
import { prisma, inCurrentTenant } from "@/lib/db/prisma";
import { runInBackground } from "@/lib/jobs/background";

export interface JobContext {
  jobId: string;
  /** Report progress 0..100 (throttled writes are fine for localhost). */
  setProgress: (progress: number) => Promise<void>;
}

type JobWorker<T> = (ctx: JobContext) => Promise<T>;

/** Create a job row and start it in the background. Returns the job id immediately. */
export async function startJob<T>(
  type: string,
  input: unknown,
  worker: JobWorker<T>
): Promise<string> {
  const job = await prisma.job.create({
    data: {
      type,
      status: "queued",
      inputJson: input !== undefined ? JSON.stringify(input) : null,
    },
  });

  // Runs after the response (so the caller can return the job id) and keeps a serverless
  // function alive until it finishes. The job keeps the organisation (tenant) of the request.
  const run = await inCurrentTenant(() => runJob(job.id, worker));
  runInBackground(run, `job ${job.id}`);
  return job.id;
}

async function runJob<T>(jobId: string, worker: JobWorker<T>) {
  const ctx: JobContext = {
    jobId,
    setProgress: async (progress) => {
      await prisma.job.update({
        where: { id: jobId },
        data: { progress: Math.max(0, Math.min(100, Math.round(progress))) },
      });
    },
  };

  try {
    await prisma.job.update({
      where: { id: jobId },
      data: { status: "running", startedAt: new Date() },
    });
    const result = await worker(ctx);
    await prisma.job.update({
      where: { id: jobId },
      data: {
        status: "done",
        progress: 100,
        resultJson: result !== undefined ? JSON.stringify(result) : null,
        finishedAt: new Date(),
      },
    });
  } catch (err) {
    console.error(`[job ${jobId}] failed`, err);
    await prisma.job.update({
      where: { id: jobId },
      data: {
        status: "error",
        error: err instanceof Error ? err.message : String(err),
        finishedAt: new Date(),
      },
    });
  }
}

/** Read job status for polling endpoints. */
export async function getJob(jobId: string) {
  return prisma.job.findUnique({ where: { id: jobId } });
}

import { MongoBulkWriteError, type Collection, type Document, type Filter, type OptionalUnlessRequiredId, type UpdateFilter, type WithId } from "mongodb";
import type { JobStatus } from "@/types/misc";

/**
 * Queue helpers shared by every MongoDB-backed job collection (enrichment and
 * audits). A job is claimed atomically with findOneAndUpdate; a "running" job
 * whose lock has expired is considered abandoned (the function that ran it
 * timed out) and can be claimed again. Attempts are counted on claim.
 */

export type QueueJob = {
  status: JobStatus;
  attempts: number;
  lastError: string | null;
  lockedUntil: Date | null;
  createdAt: Date;
  updatedAt: Date;
};

export function claimableFilter(now: Date) {
  return { $or: [{ status: "pending" as const }, { status: "running" as const, lockedUntil: { $lt: now } }] };
}

/**
 * Claims the oldest claimable job, preferring ones matching `prefer` (e.g. the
 * businesses on screen). Returns null when the queue is empty.
 */
export async function claimJob<T extends QueueJob & Document>(
  col: Collection<T>,
  opts: { lockMs: number; prefer?: Filter<T>; where?: Filter<T>; now?: Date },
): Promise<WithId<T> | null> {
  const now = opts.now ?? new Date();
  const base = { ...claimableFilter(now), ...(opts.where ?? {}) } as Filter<T>;
  const update = {
    $set: { status: "running", lockedUntil: new Date(now.getTime() + opts.lockMs), updatedAt: now },
    $inc: { attempts: 1 },
  } as unknown as UpdateFilter<T>;
  if (opts.prefer) {
    const job = await col.findOneAndUpdate({ $and: [base, opts.prefer] } as Filter<T>, update, { sort: { createdAt: 1 }, returnDocument: "after" });
    if (job) return job;
  }
  return col.findOneAndUpdate(base, update, { sort: { createdAt: 1 }, returnDocument: "after" });
}

/** Marks a claimed job as failed for this attempt: back to pending, or failed for good after `maxAttempts`. */
export async function failAttempt<T extends QueueJob & Document>(col: Collection<T>, job: WithId<T>, err: unknown, maxAttempts: number): Promise<"pending" | "failed"> {
  const status = job.attempts >= maxAttempts ? "failed" : "pending";
  const message = (err instanceof Error ? err.message : String(err)).slice(0, 300);
  await col.updateOne({ _id: job._id } as Filter<T>, { $set: { status, lastError: message, lockedUntil: null, updatedAt: new Date() } } as unknown as UpdateFilter<T>);
  return status;
}

/**
 * Inserts jobs, skipping ones rejected by a unique index (an open job already
 * exists for that item). Returns how many were actually inserted.
 */
export async function insertUnique<T extends Document>(col: Collection<T>, docs: OptionalUnlessRequiredId<T>[]): Promise<number> {
  if (!docs.length) return 0;
  try {
    return (await col.insertMany(docs, { ordered: false })).insertedCount;
  } catch (err) {
    if (!(err instanceof MongoBulkWriteError)) throw err;
    const errors = Array.isArray(err.writeErrors) ? err.writeErrors : [err.writeErrors];
    if (!errors.every((e) => e.code === 11000)) throw err;
    return err.result.insertedCount;
  }
}

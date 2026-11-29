import { appendFile, readFile, readdir, rename, unlink } from "node:fs/promises";
import path from "node:path";
import type { AnalyticsEventType, Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { cacheDir, diskCacheEnabled } from "@/lib/disk-cache";
import { logger } from "@/lib/logger";

// Deferred analytics writes. Each tracked page view (calendar, product, signal), search, product view-count bump and community
// post view used to be its own INSERT/UPDATE the moment it happened, so even a fully cached page woke the Neon compute (billed per
// active minute, with a 5-minute suspend delay) for a single row. They are now appended to a small file on the app's own disk
// and written to Neon in one batch when the database is already busy for another reason (a cache refresh — see
// noteDatabaseActivity), when the oldest pending record is FLUSH_MAX_DELAY_MS old, or right before an admin/seller analytics
// page reads them (flushAnalyticsBuffer). Every event keeps its original timestamp, so the time series is unchanged; it is just
// written a little later. Files survive Hostinger stopping idle processes and are shared by every process; a flush claims each
// file by renaming it, so two processes never write the same records twice.
//
// When the disk cache is off (CACHE_MEMORY_DISABLED in the end-to-end suite, unit tests) records are written immediately, exactly
// as before.

export const FLUSH_MAX_DELAY_MS = 2 * 60 * 60_000;
/** "The database is awake" if this process sent it something this recently (Neon suspends after 5 idle minutes). */
export const DB_AWAKE_WINDOW_MS = 4 * 60_000;
const FLUSH_BATCH_LIMIT = 500;

export type BufferedRecord =
  | { kind: "event"; at: number; type: AnalyticsEventType; userId?: string; productId?: string; metadata?: Prisma.InputJsonValue }
  | { kind: "productView"; at: number; productId: string }
  | { kind: "postView"; at: number; postId: string };

let lastDbActivity = 0;
let flushing: Promise<void> | null = null;
const fileStartedAt = Date.now();
let currentFile: string | null = null;

/** Called where the app is about to query Neon anyway (cache refreshes): pending records can ride along for free. */
export function noteDatabaseActivity(): void {
  lastDbActivity = Date.now();
}

export function bufferingEnabled(): boolean {
  return diskCacheEnabled();
}

/** Pure: should pending records be written now? */
export function shouldFlush(input: { oldestPendingAt: number | null; lastDbActivityAt: number; now: number }): boolean {
  if (input.oldestPendingAt === null) return false;
  if (input.now - input.lastDbActivityAt <= DB_AWAKE_WINDOW_MS) return true;
  return input.now - input.oldestPendingAt >= FLUSH_MAX_DELAY_MS;
}

/** Pure: turns pending records into one createMany batch and per-row counter increments. */
export function aggregate(records: BufferedRecord[]) {
  const events: Prisma.AnalyticsEventCreateManyInput[] = [];
  const productViews = new Map<string, number>();
  const postViews = new Map<string, number>();
  for (const r of records) {
    if (r.kind === "event") {
      events.push({ type: r.type, userId: r.userId, productId: r.productId, metadata: r.metadata, createdAt: new Date(r.at) });
    } else if (r.kind === "productView") {
      productViews.set(r.productId, (productViews.get(r.productId) ?? 0) + 1);
    } else {
      postViews.set(r.postId, (postViews.get(r.postId) ?? 0) + 1);
    }
  }
  return { events, productViews, postViews };
}

/** Pure: parses buffer file contents, skipping any torn or foreign line. */
export function parseBuffer(text: string): BufferedRecord[] {
  const out: BufferedRecord[] = [];
  for (const line of text.split("\n")) {
    if (!line.trim()) continue;
    try {
      const r = JSON.parse(line) as BufferedRecord;
      if (r && typeof r.at === "number" && (r.kind === "event" || r.kind === "productView" || r.kind === "postView")) out.push(r);
    } catch {
      // a half-written last line from a process that was stopped mid-append
    }
  }
  return out;
}

function bufferFileName(): string {
  currentFile ??= `analytics-buffer-${process.pid}-${fileStartedAt}.jsonl`;
  return currentFile;
}

/** Records one item: buffered on disk when possible, written straight to the database otherwise. Never throws. */
export async function recordAnalytics(record: BufferedRecord): Promise<void> {
  try {
    if (!bufferingEnabled()) return await writeRecords([record]);
    await appendFile(path.join(cacheDir(), bufferFileName()), JSON.stringify(record) + "\n").catch(async (err: NodeJS.ErrnoException) => {
      if (err.code !== "ENOENT") throw err;
      const { mkdir } = await import("node:fs/promises");
      await mkdir(cacheDir(), { recursive: true });
      await appendFile(path.join(cacheDir(), bufferFileName()), JSON.stringify(record) + "\n");
    });
    void maybeFlush();
  } catch (err) {
    // Analytics must never break the page it's tracking; fall back to a direct write.
    logger.warn("analytics buffer append failed; writing directly", { error: err instanceof Error ? err.message : String(err) });
    await writeRecords([record]).catch(() => undefined);
  }
}

/** Writes pending records if the database is awake or they are getting old. Cheap when there is nothing to do. */
export async function maybeFlush(): Promise<void> {
  if (!bufferingEnabled() || flushing) return;
  const files = await pendingFiles();
  if (!shouldFlush({ oldestPendingAt: files.oldest, lastDbActivityAt: lastDbActivity, now: Date.now() })) return;
  await flushAnalyticsBuffer();
}

/** Writes every pending record now. Admin/seller analytics pages call this before reading, so their numbers are never behind. */
export async function flushAnalyticsBuffer(): Promise<void> {
  if (!bufferingEnabled()) return;
  if (flushing) return flushing;
  flushing = (async () => {
    const { names } = await pendingFiles();
    for (const name of names) {
      const source = path.join(cacheDir(), name);
      const claimed = `${source}.claimed-${process.pid}-${Date.now()}`;
      try {
        await rename(source, claimed); // atomic: only one process gets each file
      } catch {
        continue; // another process claimed it first
      }
      // A process that wrote this file keeps appending under the same name; give it a fresh one.
      if (name === currentFile) currentFile = `analytics-buffer-${process.pid}-${Date.now()}.jsonl`;
      try {
        const records = parseBuffer(await readFile(claimed, "utf8"));
        for (let i = 0; i < records.length; i += FLUSH_BATCH_LIMIT) await writeRecords(records.slice(i, i + FLUSH_BATCH_LIMIT));
        await unlink(claimed);
      } catch (err) {
        // Put it back for the next attempt rather than losing it.
        await rename(claimed, path.join(cacheDir(), `analytics-buffer-retry-${process.pid}-${Date.now()}.jsonl`)).catch(() => undefined);
        logger.warn("analytics buffer flush failed; will retry", { error: err instanceof Error ? err.message : String(err) });
        break;
      }
    }
  })().finally(() => {
    flushing = null;
  });
  return flushing;
}

async function pendingFiles(): Promise<{ names: string[]; oldest: number | null }> {
  let names: string[];
  try {
    names = (await readdir(cacheDir())).filter((n) => n.startsWith("analytics-buffer-") && n.endsWith(".jsonl"));
  } catch {
    return { names: [], oldest: null };
  }
  // The name ends with the time the file was started: the oldest record in it is no older than that.
  const started = names.map((n) => Number(n.slice(n.lastIndexOf("-") + 1, -".jsonl".length))).filter((t) => Number.isFinite(t) && t > 0);
  return { names, oldest: names.length === 0 ? null : started.length ? Math.min(...started) : Date.now() - FLUSH_MAX_DELAY_MS };
}

async function writeRecords(records: BufferedRecord[]): Promise<void> {
  if (records.length === 0) return;
  noteDatabaseActivity();
  const { events, productViews, postViews } = aggregate(records);
  if (events.length > 0) {
    try {
      await db.analyticsEvent.createMany({ data: events });
    } catch {
      // One bad row (e.g. a product deleted since it was viewed) must not block the rest: insert one by one, dropping only failures.
      for (const data of events) await db.analyticsEvent.create({ data }).catch(() => undefined);
    }
  }
  await Promise.all([
    ...[...productViews].map(([id, n]) =>
      db.product.updateMany({ where: { id }, data: { viewCount: { increment: n } } }),
    ),
    ...[...postViews].map(([id, n]) =>
      db.communityPost.updateMany({ where: { id, status: "PUBLISHED" }, data: { viewCount: { increment: n } } }),
    ),
  ]);
}

import { db } from "@/lib/db";
import { env } from "@/lib/env";
import { logger } from "@/lib/logger";
import { diskCacheEnabled, diskGet, diskSet } from "@/lib/disk-cache";
import { listDataSources, upsertDataSource } from "@/repositories/data-source-repository";
import { runCalendarSync, type CalendarSyncResult } from "./sync-service";
import { BIQUOTE_PROVIDER_KEY } from "./providers/biquote-mapping";

// Keeps the calendar fresh WITHOUT a scheduler or Redis. The BullMQ
// worker/cron scripts (`npm run worker:calendar-sync`, `sync:trigger`) need a
// persistent process and Redis — neither exists on the current Hostinger
// shared plan (see CLAUDE.md's known gaps) — so this is the path that
// actually keeps production current:
//
//   * Whenever the calendar page renders (`after()` — never blocking the
//     response), `runCalendarSyncIfDue()` checks each external source's
//     `lastSyncAt`; if it's older than ECONOMIC_CALENDAR_SYNC_INTERVAL_MINUTES
//     (default 60) one background sync runs.
//   * Visitors are always served from our own Postgres rows; the upstream
//     API is hit at most about once per interval no matter the traffic.
//   * Which process syncs is decided by an atomic compare-and-set on the
//     DataSource row (`claimSource`), so concurrent page views / server
//     instances / the cron endpoint never double-run a pass.
//   * A cron hit on /api/cron/calendar-sync (optional) calls the same
//     function, so hourly freshness holds even with zero page views.

/** After a fully failed pass, retry after this long rather than a full interval. */
const FAILURE_RETRY_MINUTES = 10;
/** When the provider rejects or wants an API key, retrying in 10 minutes can't help: wait this long (or until a redeploy). */
export const AUTH_FAILURE_RETRY_MINUTES = 360;
/** Another process holds the claim: look again shortly. */
const CLAIMED_ELSEWHERE_RECHECK_MINUTES = 2;

// Page-view due-checks used to read the DataSource rows from Neon on EVERY calendar render — and an open calendar tab polls every
// minute — so a calendar left open kept the database awake. The earliest moment a check can be due is now remembered here
// (process memory + the shared disk cache, which survives Hostinger stopping idle processes and is shared by every process), and
// page views before it skip the database entirely. The cron trigger always checks the database. A redeploy starts with no marker,
// so a new API key or setting takes effect on the next view.
const NEXT_CHECK_KEY = "autosync:calendar:next-check";
let nextCheckAtMemory = 0;

async function readNextCheckAt(): Promise<number> {
  if (nextCheckAtMemory > Date.now() || !diskCacheEnabled()) return nextCheckAtMemory;
  const stored = await diskGet(NEXT_CHECK_KEY);
  if (stored && typeof stored.value === "number") nextCheckAtMemory = stored.value;
  return nextCheckAtMemory;
}

async function writeNextCheckAt(at: number): Promise<void> {
  nextCheckAtMemory = at;
  if (diskCacheEnabled()) await diskSet(NEXT_CHECK_KEY, { value: at, freshUntil: at, staleUntil: at + 86_400_000 });
}

/** Pure: does any failure message say the provider wants (or refused) an API key? */
export function isAuthFailure(errors: string[] | undefined): boolean {
  return (errors ?? []).some((e) => /api key|\((401|402|403)\)/i.test(e));
}

/** Pure: when may the next page view check the database again, given this check's outcome? */
export function nextCheckAfter(outcome: AutoSyncOutcome, now: number, intervalMinutes: number): number {
  const minutes = (m: number) => now + m * 60_000;
  switch (outcome.status) {
    case "not_due":
      return outcome.nextDueAt ? Math.max(outcome.nextDueAt.getTime(), minutes(1)) : minutes(intervalMinutes);
    case "claimed_elsewhere":
      return minutes(CLAIMED_ELSEWHERE_RECHECK_MINUTES);
    case "ran":
      if (isAuthFailure(outcome.result.errors)) return minutes(AUTH_FAILURE_RETRY_MINUTES);
      return outcome.result.itemsFailed > 0 ? minutes(FAILURE_RETRY_MINUTES) : minutes(intervalMinutes);
    case "failed":
      return minutes(FAILURE_RETRY_MINUTES);
    default:
      return minutes(intervalMinutes);
  }
}
/** First-ever pass also backfills this many days of history (env max is 30). */
const FIRST_RUN_RECENT_DAYS = 30;
/** A forced run still refuses to overlap one that started this recently. */
const FORCE_MIN_GAP_SECONDS = 60;

/** Pure: is a source due for a sync pass? Never-synced sources always are. */
export function isSyncDue(lastSyncAt: Date | null, now: Date, intervalMinutes: number): boolean {
  if (!lastSyncAt) return true;
  return now.getTime() - lastSyncAt.getTime() >= intervalMinutes * 60_000;
}

export type AutoSyncOutcome =
  | { status: "disabled" }
  | { status: "no_sources" }
  | { status: "not_due"; nextDueAt: Date | null }
  | { status: "claimed_elsewhere" }
  | { status: "ran"; result: CalendarSyncResult; backfilled: boolean }
  | { status: "failed"; error: string };

/**
 * Returns every calendar DataSource, first registering the biquote calendar
 * source if it has no row yet — production's `data_sources` table starts
 * empty (it's never seeded there). Create-only: an existing row (enabled or
 * not) is never touched, so an admin who later disables it (e.g. to switch
 * providers) is never silently overridden. Checks the real rows every time
 * rather than remembering "already done" in memory, so the row being
 * removed out from under a running server self-heals on the next trigger.
 */
async function listCalendarSourcesEnsuringDefault() {
  let sources = await listDataSources("CALENDAR");
  // Any real feed row (enabled or not) means an admin has chosen: register the default only on a table with none,
  // so switching providers is never undone and two feeds are never enabled by accident.
  if (!sources.some((s) => s.providerKey !== "manual")) {
    await upsertDataSource({
      name: "biquote economic calendar",
      kind: "CALENDAR",
      providerKey: BIQUOTE_PROVIDER_KEY,
      enabled: true,
    });
    sources = await listDataSources("CALENDAR");
  }
  return sources;
}

/** Atomic compare-and-set: true only for the one caller that moved this
 * source's lastSyncAt forward while it was still due. */
async function claimSource(id: string, dueBefore: Date, now: Date): Promise<boolean> {
  const claimed = await db.dataSource.updateMany({
    where: { id, enabled: true, OR: [{ lastSyncAt: null }, { lastSyncAt: { lt: dueBefore } }] },
    data: { lastSyncAt: now, lastSyncStatus: "RUNNING" },
  });
  return claimed.count === 1;
}

export async function runCalendarSyncIfDue(options: { trigger: "page" | "cron"; force?: boolean }): Promise<AutoSyncOutcome> {
  // The page trigger honors the on/off switch; an explicit cron call is a
  // deliberate request and always allowed.
  if (options.trigger === "page" && !env.ECONOMIC_CALENDAR_AUTO_SYNC) return { status: "disabled" };

  if (options.trigger === "page" && !options.force) {
    const nextCheckAt = await readNextCheckAt();
    if (Date.now() < nextCheckAt) return { status: "not_due", nextDueAt: new Date(nextCheckAt) };
    const outcome = await checkAndRun(options);
    await writeNextCheckAt(nextCheckAfter(outcome, Date.now(), env.ECONOMIC_CALENDAR_SYNC_INTERVAL_MINUTES));
    return outcome;
  }
  return checkAndRun(options);
}

async function checkAndRun(options: { trigger: "page" | "cron"; force?: boolean }): Promise<AutoSyncOutcome> {

  try {
    // "manual" reads our own table — nothing external to keep fresh.
    const sources = (await listCalendarSourcesEnsuringDefault()).filter((s) => s.enabled && s.providerKey !== "manual");
    if (sources.length === 0) return { status: "no_sources" };

    const now = new Date();
    const intervalMs = env.ECONOMIC_CALENDAR_SYNC_INTERVAL_MINUTES * 60_000;
    const dueBefore = options.force
      ? new Date(now.getTime() - FORCE_MIN_GAP_SECONDS * 1000)
      : new Date(now.getTime() - intervalMs);

    const due = options.force ? sources : sources.filter((s) => isSyncDue(s.lastSyncAt, now, env.ECONOMIC_CALENDAR_SYNC_INTERVAL_MINUTES));
    if (due.length === 0) {
      const oldest = sources.map((s) => s.lastSyncAt).filter((d): d is Date => !!d).sort((a, b) => a.getTime() - b.getTime())[0];
      return { status: "not_due", nextDueAt: oldest ? new Date(oldest.getTime() + intervalMs) : null };
    }

    const claimedSources: typeof due = [];
    for (const source of due) {
      if (await claimSource(source.id, dueBefore, now)) claimedSources.push(source);
    }
    if (claimedSources.length === 0) return { status: "claimed_elsewhere" };

    // A never-synced source gets a one-time history backfill so past
    // releases (with their actual values) are on the calendar from day one.
    const backfill = claimedSources.some((s) => s.lastSyncAt === null);
    const result = await runCalendarSync(
      backfill ? { recentDays: FIRST_RUN_RECENT_DAYS, upcomingDays: env.ECONOMIC_CALENDAR_SYNC_UPCOMING_DAYS } : undefined,
      backfill ? "calendarSyncBackfill" : "calendarSync"
    );

    // A source whose fetch failed (upstream down, changed response shape)
    // retries sooner than a full interval, but not immediately — never
    // hammer a struggling API. Judged per source from its own recorded
    // status, not from the run's totals: another source (e.g. "manual")
    // processing rows would otherwise mask this one failing.
    const failedIds = (
      await db.dataSource.findMany({
        where: { id: { in: claimedSources.map((s) => s.id) }, lastSyncStatus: "FAILED" },
        select: { id: true },
      })
    ).map((s) => s.id);
    if (failedIds.length > 0) {
      const retryMinutes = isAuthFailure(result.errors) ? AUTH_FAILURE_RETRY_MINUTES : FAILURE_RETRY_MINUTES;
      await db.dataSource.updateMany({
        where: { id: { in: failedIds } },
        data: { lastSyncAt: new Date(Date.now() - intervalMs + retryMinutes * 60_000) },
      });
    }

    return { status: "ran", result, backfilled: backfill };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    logger.error("calendar auto-sync failed", { trigger: options.trigger, error: message });
    return { status: "failed", error: message };
  }
}

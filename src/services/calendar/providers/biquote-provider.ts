import { env } from "@/lib/env";
import { logger } from "@/lib/logger";
import type { CalendarEventInput, CalendarProvider } from "./types";
import { formatApiDate } from "./financecalendar-mapping";
import {
  BIQUOTE_ATTRIBUTION,
  BIQUOTE_MAX_LIMIT,
  BIQUOTE_PROVIDER_KEY,
  mapBiquoteEvent,
  parseBiquoteResponse,
  type RawBiquoteEvent,
} from "./biquote-mapping";

// biquote economic calendar — free, keyless, commercial display allowed (see
// biquote-mapping.ts for the feed's shape and its terms). Queried ONLY from the
// sync job, never from a page or API-route request, so page loads are served
// from our own Postgres rows and a slow/down upstream can't slow a request.
//
// Enable this DataSource row and disable the other calendar feeds at
// /admin/data-sources: their externalIds use different prefixes, so two enabled
// feeds would list the same real event twice.

const REQUEST_TIMEOUT_MS = 20_000;
const MAX_ATTEMPTS = 3;
const RETRY_BASE_DELAY_MS = 500;
const USER_AGENT = "nurumarkets-calendar-sync/1.0 (+https://nurumarkets.com)";
const DAY_MS = 86_400_000;
/** First request covers this many days; a full response is bisected, so busy weeks cost a few more requests, not lost rows. */
const INITIAL_CHUNK_DAYS = 7;

class NonRetryableError extends Error {}

async function fetchJsonWithRetry(url: string): Promise<unknown> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    try {
      const res = await fetch(url, {
        headers: { Accept: "application/json", "User-Agent": USER_AGENT },
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        cache: "no-store",
      });
      if (res.ok) return await res.json();
      if (res.status >= 400 && res.status < 500 && res.status !== 429) {
        throw new NonRetryableError(`biquote request failed (${res.status})`);
      }
      lastError = new Error(`biquote request failed (${res.status})`);
    } catch (err) {
      if (err instanceof NonRetryableError) throw err;
      lastError = err instanceof Error ? new Error(`biquote request failed: ${err.name}`) : err;
    }
    if (attempt < MAX_ATTEMPTS) {
      await new Promise((resolve) => setTimeout(resolve, RETRY_BASE_DELAY_MS * 2 ** (attempt - 1)));
      logger.warn("biquote provider retrying", { attempt });
    }
  }
  throw lastError instanceof Error ? lastError : new Error("biquote request failed");
}

export class BiquoteCalendarProvider implements CalendarProvider {
  readonly key = BIQUOTE_PROVIDER_KEY;
  readonly attribution = { ...BIQUOTE_ATTRIBUTION };

  async getEvents({ from, to }: { from: Date; to: Date }): Promise<CalendarEventInput[]> {
    const byId = new Map<string, RawBiquoteEvent>();
    let rejected = 0;

    // Holidays have importance "none", so the importance filter would drop
    // them — they are a separate, much smaller query.
    const queries: Record<string, string>[] = [{ importance: env.BIQUOTE_MIN_IMPORTANCE }, { type: "holiday" }];
    for (const query of queries) {
      const start = Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), from.getUTCDate());
      const end = Date.UTC(to.getUTCFullYear(), to.getUTCMonth(), to.getUTCDate());
      for (let chunkStart = start; chunkStart <= end; chunkStart += INITIAL_CHUNK_DAYS * DAY_MS) {
        const chunkEnd = Math.min(chunkStart + (INITIAL_CHUNK_DAYS - 1) * DAY_MS, end);
        const rows = await this.fetchRange(new Date(chunkStart), new Date(chunkEnd), query);
        rejected += rows.rejected;
        for (const raw of rows.valid) byId.set(raw.id, raw);
      }
    }

    const events: CalendarEventInput[] = [];
    for (const raw of byId.values()) {
      const mapped = mapBiquoteEvent(raw);
      if (mapped) events.push(mapped);
      else rejected += 1;
    }
    if (rejected > 0) logger.warn("biquote provider rejected malformed rows", { rejected, kept: events.length });
    return events;
  }

  private async fetchRange(
    from: Date,
    to: Date,
    query: Record<string, string>
  ): Promise<{ valid: RawBiquoteEvent[]; rejected: number }> {
    const base = env.BIQUOTE_API_URL.replace(/\/$/, "");
    const params = new URLSearchParams({
      from: `${formatApiDate(from)}T00:00:00Z`,
      to: `${formatApiDate(to)}T23:59:59Z`,
      limit: String(BIQUOTE_MAX_LIMIT),
      ...query,
    });
    const { valid, rejected, total } = parseBiquoteResponse(await fetchJsonWithRetry(`${base}/calendar?${params}`));

    const days = Math.round((to.getTime() - from.getTime()) / DAY_MS) + 1;
    if (total >= BIQUOTE_MAX_LIMIT) {
      if (days <= 1) {
        logger.warn("biquote provider: a single day hit the row limit; some rows may be missing", { day: formatApiDate(from) });
        return { valid, rejected };
      }
      const half = Math.floor(days / 2);
      const midpoint = new Date(from.getTime() + (half - 1) * DAY_MS);
      const next = new Date(midpoint.getTime() + DAY_MS);
      const [a, b] = [await this.fetchRange(from, midpoint, query), await this.fetchRange(next, to, query)];
      return { valid: [...a.valid, ...b.valid], rejected: rejected + a.rejected + b.rejected };
    }
    return { valid, rejected };
  }

  /** No lookup-by-id used; the app reads single events from its own DB. */
  async getEvent(): Promise<CalendarEventInput | null> {
    return null;
  }

  /** History is served from our own stored rows (calendar-service.getHistoricalData). */
  async getHistoricalData(): Promise<CalendarEventInput[]> {
    return [];
  }
}

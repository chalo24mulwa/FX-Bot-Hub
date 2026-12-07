import { env } from "@/lib/env";
import { logger } from "@/lib/logger";
import type { CalendarEventInput, CalendarProvider } from "./types";
import { formatApiDate, splitDateRange } from "./financecalendar-mapping";
import { FMP_ATTRIBUTION, FMP_MAX_RANGE_DAYS, FMP_PROVIDER_KEY, mapFmpEvent, parseFmpResponse } from "./fmp-mapping";

// Financial Modeling Prep economic calendar — see fmp-mapping.ts for the feed's
// shape and the LICENSING caveat (public display needs a commercial agreement
// with FMP). Gated on FMP_API_KEY; with none set every method throws a clear
// "not configured" error and the sync records it on /admin/data-sources.
// Queried ONLY from the sync job, never from a page or API-route request.
//
// Provider-independent: enable this DataSource row and disable the other
// calendar feeds at /admin/data-sources — their externalIds use different
// prefixes, so two enabled feeds would list the same real event twice.

const REQUEST_TIMEOUT_MS = 20_000;
const MAX_ATTEMPTS = 3;
const RETRY_BASE_DELAY_MS = 500;
const USER_AGENT = "nurumarkets-calendar-sync/1.0 (+https://nurumarkets.com)";

class NonRetryableError extends Error {}

async function fetchJsonWithRetry(url: URL): Promise<unknown> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    try {
      const res = await fetch(url, {
        headers: { Accept: "application/json", "User-Agent": USER_AGENT },
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        cache: "no-store",
      });
      if (res.ok) return await res.json();
      // The message never includes the URL (it carries the key).
      if (res.status === 401 || res.status === 403) {
        throw new NonRetryableError(`Financial Modeling Prep refused the API key (${res.status}) — check FMP_API_KEY`);
      }
      if (res.status === 402) {
        throw new NonRetryableError(`Financial Modeling Prep says this plan doesn't include the economic calendar (402) — upgrade the plan`);
      }
      if (res.status >= 400 && res.status < 500 && res.status !== 429) {
        throw new NonRetryableError(`Financial Modeling Prep request failed (${res.status})`);
      }
      lastError = new Error(`Financial Modeling Prep request failed (${res.status})`);
    } catch (err) {
      if (err instanceof NonRetryableError) throw err;
      lastError = err instanceof Error ? new Error(`Financial Modeling Prep request failed: ${err.name}`) : err;
    }
    if (attempt < MAX_ATTEMPTS) {
      await new Promise((resolve) => setTimeout(resolve, RETRY_BASE_DELAY_MS * 2 ** (attempt - 1)));
      logger.warn("fmp provider retrying", { attempt });
    }
  }
  throw lastError instanceof Error ? lastError : new Error("Financial Modeling Prep request failed");
}

export class FmpCalendarProvider implements CalendarProvider {
  readonly key = FMP_PROVIDER_KEY;
  readonly attribution = { ...FMP_ATTRIBUTION };

  async getEvents({ from, to }: { from: Date; to: Date }): Promise<CalendarEventInput[]> {
    const apiKey = env.FMP_API_KEY?.trim();
    if (!apiKey) throw new Error("Financial Modeling Prep is not configured — set FMP_API_KEY");

    const taken = new Set<string>();
    const events: CalendarEventInput[] = [];
    let rejected = 0;

    for (const range of splitDateRange(from, to, FMP_MAX_RANGE_DAYS)) {
      const url = new URL(`${env.FMP_API_URL.replace(/\/$/, "")}/economic-calendar`);
      url.searchParams.set("from", formatApiDate(range.from));
      url.searchParams.set("to", formatApiDate(range.to));
      url.searchParams.set("apikey", apiKey);

      const parsed = parseFmpResponse(await fetchJsonWithRetry(url));
      rejected += parsed.rejected;
      for (const raw of parsed.valid) {
        const mapped = mapFmpEvent(raw, taken);
        if (!mapped) {
          rejected += 1;
          continue;
        }
        taken.add(mapped.externalId);
        events.push(mapped);
      }
    }

    if (rejected > 0) logger.warn("fmp provider rejected malformed rows", { rejected, kept: events.length });
    return events;
  }

  /** No lookup-by-id endpoint; the app reads single events from its own DB. */
  async getEvent(): Promise<CalendarEventInput | null> {
    return null;
  }

  /** History is served from our own stored rows (calendar-service.getHistoricalData). */
  async getHistoricalData(): Promise<CalendarEventInput[]> {
    return [];
  }
}

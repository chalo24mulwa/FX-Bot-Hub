import { z } from "zod";
import type { EventCategory, EventImpact } from "@prisma/client";
import type { CalendarEventInput } from "./types";
import { mapCategory } from "./authorized-provider-mapping";
import { countryName, normalizeCurrency } from "./fmp-mapping";

// Pure request/response mapping for BiquoteCalendarProvider — no env, DB or
// network, so it is unit-testable (biquote-mapping.test.ts).
//
// biquote (https://biquote.io, docs at /docs/#economic-calendar) serves an
// economic calendar as free, keyless JSON:
//   GET https://biquote.io/api/calendar?from=&to=&importance=&type=&countries=&limit=
//   * a bare JSON array, oldest first, `limit` 1-500 (default 200) — a full
//     response may be truncated, so the provider bisects the range;
//   * rolling window of about 90 days back and 90 forward, 54 countries;
//   * rows: id (unique per occurrence), eventId (the series), time (UTC ISO),
//     countryCode, currency, name, importance (none|low|medium|high),
//     type (event|indicator|holiday), sector, unit, multiplier, digits,
//     actual/forecast/previous/revisedPrevious (numbers, null = not published),
//     timeMode (exact|tentative|date), sourceUrl (the statistics office / central bank).
// Terms (https://biquote.io/terms, 30 Sep 2026): free, commercial display allowed,
// no key, attribution appreciated but not required; no SLA; "we can only give you
// the rights we have" (the data originates from third parties).

export const BIQUOTE_PROVIDER_KEY = "biquote";
export const BIQUOTE_ATTRIBUTION = { name: "biquote", url: "https://biquote.io" } as const;
export const BIQUOTE_MAX_LIMIT = 500;

const nullableNumber = z.number().finite().nullable().optional();

const RawEventSchema = z.object({
  id: z.union([z.string(), z.number()]).transform(String),
  time: z.string(),
  countryCode: z.string().nullable().optional(),
  currency: z.string().nullable().optional(),
  name: z.string().min(1),
  importance: z.string().nullable().optional(),
  type: z.string().nullable().optional(),
  sector: z.string().nullable().optional(),
  unit: z.string().nullable().optional(),
  multiplier: z.string().nullable().optional(),
  digits: z.number().int().min(0).max(8).nullable().optional(),
  actual: nullableNumber,
  forecast: nullableNumber,
  previous: nullableNumber,
  timeMode: z.string().nullable().optional(),
  sourceUrl: z.string().nullable().optional(),
});
export type RawBiquoteEvent = z.infer<typeof RawEventSchema>;

/** Throws on a non-array payload (API changed or errored) so a sync fails loudly and keeps its stored rows. */
export function parseBiquoteResponse(payload: unknown): { valid: RawBiquoteEvent[]; rejected: number; total: number } {
  if (!Array.isArray(payload)) throw new Error("biquote returned an unexpected response (no array of events).");
  const valid: RawBiquoteEvent[] = [];
  let rejected = 0;
  for (const row of payload) {
    const parsed = RawEventSchema.safeParse(row);
    if (parsed.success) valid.push(parsed.data);
    else rejected += 1;
  }
  return { valid, rejected, total: payload.length };
}

export function mapBiquoteImpact(importance: string | null | undefined): EventImpact {
  switch ((importance ?? "").trim().toLowerCase()) {
    case "high":
      return "HIGH";
    case "medium":
      return "MEDIUM";
    case "low":
      return "LOW";
    default:
      return "OTHER";
  }
}

const MULTIPLIER_SUFFIX: Record<string, string> = { thousands: "K", millions: "M", billions: "B", trillions: "T" };

/**
 * Renders a value the way a calendar reads it: "0.3%", "152K", "172.7B".
 * Unit/multiplier say how to *render* a number, never to multiply it out. The
 * leading number stays parseable (the table colours Actual vs Forecast with
 * parseFloat). null means "not published" — never 0.
 */
export function formatBiquoteValue(
  value: number | null | undefined,
  unit: string | null | undefined,
  multiplier: string | null | undefined,
  digits: number | null | undefined
): string | undefined {
  if (value === null || value === undefined || !Number.isFinite(value)) return undefined;
  const places = digits ?? 2;
  const body = value.toLocaleString("en-US", { minimumFractionDigits: places, maximumFractionDigits: places });
  const suffix = (MULTIPLIER_SUFFIX[(multiplier ?? "").toLowerCase()] ?? "") + ((unit ?? "").toLowerCase() === "percent" ? "%" : "");
  return `${body}${suffix}`;
}

const SECTOR_CATEGORY: Record<string, EventCategory> = {
  jobs: "EMPLOYMENT",
  prices: "INFLATION",
  gdp: "GDP",
  housing: "HOUSING",
  consumer: "CONSUMER",
  government: "POLITICS",
};

function mapBiquoteCategory(sector: string | null | undefined, name: string): EventCategory {
  const byName = mapCategory(undefined, name);
  if (byName !== "OTHER") return byName;
  if (/labou?r|\bjobs\b|claims/i.test(name)) return "EMPLOYMENT";
  return SECTOR_CATEGORY[(sector ?? "").toLowerCase()] ?? "OTHER";
}

/** Returns null for a row whose timestamp doesn't parse (rejected + counted by the caller). */
export function mapBiquoteEvent(raw: RawBiquoteEvent): CalendarEventInput | null {
  const parsedTime = new Date(raw.time);
  if (Number.isNaN(parsedTime.getTime())) return null;

  // "date" / "tentative" mean the clock part is a placeholder: show the day only.
  // Noon UTC is the same calendar day for viewers from UTC-11 to UTC+11
  // (midnight UTC would slide to the previous day for anyone west of Greenwich).
  const allDay = (raw.timeMode ?? "exact").toLowerCase() !== "exact";
  const eventTime = allDay ? new Date(`${parsedTime.toISOString().slice(0, 10)}T12:00:00Z`) : parsedTime;

  const holiday = (raw.type ?? "").toLowerCase() === "holiday";
  const actual = formatBiquoteValue(raw.actual, raw.unit, raw.multiplier, raw.digits);
  const title = raw.name.replace(/\s+/g, " ").trim();

  return {
    externalId: `${BIQUOTE_PROVIDER_KEY}:${raw.id}`,
    country: countryName(raw.countryCode),
    currency: normalizeCurrency(raw.currency),
    title,
    impact: holiday ? "HOLIDAY" : mapBiquoteImpact(raw.importance),
    category: holiday ? "OTHER" : mapBiquoteCategory(raw.sector, title),
    eventTime,
    allDay,
    actual,
    forecast: formatBiquoteValue(raw.forecast, raw.unit, raw.multiplier, raw.digits),
    previous: formatBiquoteValue(raw.previous, raw.unit, raw.multiplier, raw.digits),
    sourceUrl: raw.sourceUrl?.startsWith("https://") ? raw.sourceUrl : undefined,
    status: actual ? "RELEASED" : "SCHEDULED",
  };
}

import { z } from "zod";
import type { EventCategory, EventImpact } from "@prisma/client";
import type { CalendarEventInput } from "./types";
import { mapCategory } from "./authorized-provider-mapping";

// Pure request/response mapping for FmpCalendarProvider — no env, DB or
// network, so it is unit-testable (fmp-mapping.test.ts). Same split as
// financecalendar-mapping.ts / authorized-provider-mapping.ts.
//
// Financial Modeling Prep, "Economic Data Releases Calendar API"
// (https://site.financialmodelingprep.com/developer/docs/stable/economics-calendar):
//   GET https://financialmodelingprep.com/stable/economic-calendar?from=&to=&apikey=
//   * range max 90 days; times are UTC ("2026-07-29 03:30:00")
//   * rows: { date, country (ISO code), event, currency, previous, estimate,
//     actual, change, impact ("Low"|"Medium"|"High"), changePercentage, unit }
//   * no id field -> externalId is built from date + country + event name
//
// LICENSING: FMP's individual-plan terms limit use to personal, non-commercial
// purposes and forbid displaying FMP Data to others; a public site needs a
// separate commercial/enterprise agreement with FMP. Do not enable this source
// in production without one (see docs/APPS.md-style notes in CLAUDE.md).

export const FMP_PROVIDER_KEY = "fmp";
export const FMP_ATTRIBUTION = { name: "Financial Modeling Prep", url: "https://site.financialmodelingprep.com" } as const;
export const FMP_MAX_RANGE_DAYS = 90;

const nullableValue = z.union([z.string(), z.number()]).nullable().optional();

const RawEventSchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}(:\d{2})?$/),
  country: z.string().nullable().optional(),
  event: z.string().min(1),
  currency: z.string().nullable().optional(),
  previous: nullableValue,
  estimate: nullableValue,
  actual: nullableValue,
  impact: z.string().nullable().optional(),
  unit: z.string().nullable().optional(),
});
export type RawFmpEvent = z.infer<typeof RawEventSchema>;

/**
 * FMP reports some failures as HTTP 200 with `{ "Error Message": "..." }`.
 * Anything that isn't an array is a shape change or an error: throw, so the
 * sync fails loudly and keeps serving the rows it already has.
 */
export function parseFmpResponse(payload: unknown): { valid: RawFmpEvent[]; rejected: number; total: number } {
  if (!Array.isArray(payload)) {
    const message =
      payload && typeof payload === "object" && "Error Message" in payload
        ? String((payload as Record<string, unknown>)["Error Message"]).slice(0, 200)
        : "no array of events";
    throw new Error(`Financial Modeling Prep returned an unexpected response (${message}).`);
  }
  const valid: RawFmpEvent[] = [];
  let rejected = 0;
  for (const row of payload) {
    const parsed = RawEventSchema.safeParse(row);
    if (parsed.success) valid.push(parsed.data);
    else rejected += 1;
  }
  return { valid, rejected, total: payload.length };
}

export function mapFmpImpact(impact: string | null | undefined): EventImpact {
  switch ((impact ?? "").trim().toLowerCase()) {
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

const regionNames = (() => {
  try {
    return new Intl.DisplayNames(["en"], { type: "region" });
  } catch {
    return null;
  }
})();

/** "US" -> "United States". FMP uses "EU" for the euro area; unknown codes stay as given. */
export function countryName(code: string | null | undefined): string {
  const upper = (code ?? "").trim().toUpperCase();
  if (!upper) return "Global";
  if (upper === "EU" || upper === "EZ") return "Euro Area";
  if (upper.length !== 2) return code!.trim();
  try {
    return regionNames?.of(upper) ?? upper;
  } catch {
    return upper;
  }
}

/** A currency code only if it is really three letters; otherwise the neutral bucket the other providers use. */
export function normalizeCurrency(currency: string | null | undefined): string {
  const upper = (currency ?? "").trim().toUpperCase();
  return /^[A-Z]{3}$/.test(upper) ? upper : "GLOBAL";
}

function valueText(value: string | number | null | undefined): string | undefined {
  if (value === null || value === undefined) return undefined;
  const text = String(value).trim();
  return text === "" ? undefined : text;
}

function slugify(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
}

function mapFmpCategory(event: string): EventCategory {
  const mapped = mapCategory(undefined, event);
  if (mapped !== "OTHER") return mapped;
  return /labou?r|\bjobs\b/i.test(event) ? "EMPLOYMENT" : "OTHER";
}

/** "2026-07-29 03:30:00" is UTC. Returns null when it doesn't parse. */
export function parseFmpDate(value: string): Date | null {
  const date = new Date(`${value.trim().replace(" ", "T")}${value.length <= 16 ? ":00" : ""}Z`);
  return Number.isNaN(date.getTime()) ? null : date;
}

/**
 * The feed has no id. Date (day) + country + event name is stable when a
 * release moves within its day or gets its actual value; a same-day repeat of
 * the same event name (rare) gets the time appended so neither overwrites the
 * other.
 */
export function buildFmpExternalId(raw: RawFmpEvent, eventTime: Date, taken: Set<string>): string {
  const day = eventTime.toISOString().slice(0, 10);
  const base = `${FMP_PROVIDER_KEY}:${day}-${(raw.country ?? "xx").trim().toLowerCase() || "xx"}-${slugify(raw.event)}`;
  if (!taken.has(base)) return base;
  const withTime = `${base}-${eventTime.toISOString().slice(11, 16).replace(":", "")}`;
  return taken.has(withTime) ? `${withTime}-${taken.size}` : withTime;
}

/** Returns null for a row whose timestamp doesn't parse (rejected + counted by the caller). */
export function mapFmpEvent(raw: RawFmpEvent, taken: Set<string>): CalendarEventInput | null {
  const eventTime = parseFmpDate(raw.date);
  if (!eventTime) return null;

  const title = raw.event.replace(/\s+/g, " ").trim();
  const actual = valueText(raw.actual);
  const holiday = /\bholiday\b/i.test(title);

  return {
    externalId: buildFmpExternalId(raw, eventTime, taken),
    country: countryName(raw.country),
    currency: normalizeCurrency(raw.currency),
    title,
    impact: holiday ? "HOLIDAY" : mapFmpImpact(raw.impact),
    category: holiday ? "OTHER" : mapFmpCategory(title),
    eventTime,
    actual,
    forecast: valueText(raw.estimate),
    previous: valueText(raw.previous),
    unit: raw.unit?.trim() || undefined,
    status: actual ? "RELEASED" : "SCHEDULED",
  };
}

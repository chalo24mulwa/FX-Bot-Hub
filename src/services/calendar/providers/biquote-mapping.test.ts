import { describe, expect, it } from "vitest";
import { formatBiquoteValue, mapBiquoteEvent, mapBiquoteImpact, parseBiquoteResponse } from "./biquote-mapping";

// Rows are real ones captured from https://biquote.io/api/calendar (Oct–Dec 2026).
const JOBLESS = {
  id: "a:317674",
  eventId: "a:840140001",
  time: "2026-10-01T12:30:00Z",
  period: "2026-09-26T00:00:00Z",
  countryCode: "US",
  currency: "USD",
  name: "Initial Jobless Claims",
  importance: "high",
  type: "indicator",
  sector: "jobs",
  unit: "none",
  multiplier: "thousands",
  digits: 0,
  actual: 197,
  forecast: 192,
  previous: 197,
  revisedPrevious: 198,
  revision: 0,
  timeMode: "exact",
  sourceUrl: "https://www.dol.gov",
  source: "biquote",
};
const RBA = {
  id: "a:258540",
  time: "2026-12-08T04:30:00Z",
  countryCode: "AU",
  currency: "AUD",
  name: "RBA Interest Rate Decision",
  importance: "high",
  type: "indicator",
  sector: "money",
  unit: "percent",
  multiplier: "none",
  digits: 2,
  actual: null,
  forecast: null,
  previous: null,
  timeMode: "exact",
  sourceUrl: "https://www.rba.gov.au/",
};
const HOLIDAY = {
  id: "a:300017",
  time: "2026-10-01T00:00:00Z",
  countryCode: "CN",
  currency: "CNY",
  name: "National Day",
  importance: "none",
  type: "holiday",
  sector: "holidays",
  unit: "none",
  multiplier: "none",
  digits: 0,
  actual: null,
  forecast: null,
  previous: null,
  timeMode: "date",
  sourceUrl: "https://publicholidays.cn/",
};

const first = (row: unknown) => parseBiquoteResponse([row]).valid[0];

describe("parseBiquoteResponse", () => {
  it("keeps valid rows, counts malformed ones, and reports the total", () => {
    const { valid, rejected, total } = parseBiquoteResponse([JOBLESS, { id: "x" }, "junk"]);
    expect(valid).toHaveLength(1);
    expect(rejected).toBe(2);
    expect(total).toBe(3);
  });

  it("throws on a non-array so a sync fails loudly instead of wiping data", () => {
    expect(() => parseBiquoteResponse({ error: "rate limited" })).toThrow(/unexpected response/);
    expect(() => parseBiquoteResponse(null)).toThrow();
  });

  it("coerces a numeric id to a string", () => {
    expect(parseBiquoteResponse([{ ...JOBLESS, id: 42 }]).valid[0].id).toBe("42");
  });
});

describe("mapBiquoteEvent", () => {
  it("maps a released high-impact row with its source link", () => {
    const mapped = mapBiquoteEvent(first(JOBLESS))!;
    expect(mapped).toMatchObject({
      externalId: "biquote:a:317674",
      country: "United States",
      currency: "USD",
      title: "Initial Jobless Claims",
      impact: "HIGH",
      category: "EMPLOYMENT",
      actual: "197K",
      forecast: "192K",
      previous: "197K",
      status: "RELEASED",
      allDay: false,
      sourceUrl: "https://www.dol.gov",
    });
    expect(mapped.eventTime.toISOString()).toBe("2026-10-01T12:30:00.000Z");
  });

  it("leaves an upcoming release with no values and SCHEDULED, never 0", () => {
    const mapped = mapBiquoteEvent(first(RBA))!;
    expect(mapped.actual).toBeUndefined();
    expect(mapped.forecast).toBeUndefined();
    expect(mapped.status).toBe("SCHEDULED");
    expect(mapped.category).toBe("CENTRAL_BANK");
    expect(mapped.currency).toBe("AUD");
  });

  it("treats an actual of exactly 0 as a real, released value", () => {
    const mapped = mapBiquoteEvent(first({ ...RBA, actual: 0 }))!;
    expect(mapped.actual).toBe("0.00%");
    expect(mapped.status).toBe("RELEASED");
  });

  it("files holidays as HOLIDAY and anchors a date-only row at noon UTC", () => {
    const mapped = mapBiquoteEvent(first(HOLIDAY))!;
    expect(mapped.impact).toBe("HOLIDAY");
    expect(mapped.allDay).toBe(true);
    expect(mapped.eventTime.toISOString()).toBe("2026-10-01T12:00:00.000Z");
  });

  it("shows only the day for a tentative time", () => {
    const mapped = mapBiquoteEvent(first({ ...RBA, timeMode: "tentative", time: "2026-12-08T00:00:00Z" }))!;
    expect(mapped.allDay).toBe(true);
    expect(mapped.eventTime.toISOString()).toBe("2026-12-08T12:00:00.000Z");
  });

  it("rejects a row whose timestamp doesn't parse, and drops a non-https source link", () => {
    expect(mapBiquoteEvent(first({ ...RBA, time: "soon" }))).toBeNull();
    expect(mapBiquoteEvent(first({ ...RBA, sourceUrl: "javascript:alert(1)" }))!.sourceUrl).toBeUndefined();
  });

  it("names the euro area and falls back to the code for an unknown country", () => {
    expect(mapBiquoteEvent(first({ ...RBA, countryCode: "EU", currency: "EUR" }))!.country).toBe("Euro Area");
    expect(mapBiquoteEvent(first({ ...RBA, currency: null }))!.currency).toBe("GLOBAL");
  });
});

describe("formatBiquoteValue", () => {
  it("renders percent, multipliers and digits the way a calendar reads", () => {
    expect(formatBiquoteValue(0.3, "percent", "none", 1)).toBe("0.3%");
    expect(formatBiquoteValue(172.7, "currency", "billions", 1)).toBe("172.7B");
    expect(formatBiquoteValue(152000, "job", "thousands", 0)).toBe("152,000K");
    expect(formatBiquoteValue(51.6, "none", "none", 1)).toBe("51.6");
    expect(formatBiquoteValue(-1.1, "percent", null, 1)).toBe("-1.1%");
  });

  it("returns undefined for a missing value", () => {
    expect(formatBiquoteValue(null, "percent", "none", 1)).toBeUndefined();
    expect(formatBiquoteValue(undefined, null, null, null)).toBeUndefined();
  });

  it("keeps the leading number parseable (the table colours Actual vs Forecast with parseFloat)", () => {
    expect(parseFloat(formatBiquoteValue(-1.1, "percent", "none", 1)!)).toBe(-1.1);
  });
});

describe("mapBiquoteImpact", () => {
  it("maps importance words, defaulting to OTHER", () => {
    expect(mapBiquoteImpact("high")).toBe("HIGH");
    expect(mapBiquoteImpact("Medium")).toBe("MEDIUM");
    expect(mapBiquoteImpact("low")).toBe("LOW");
    expect(mapBiquoteImpact("none")).toBe("OTHER");
    expect(mapBiquoteImpact(undefined)).toBe("OTHER");
  });
});

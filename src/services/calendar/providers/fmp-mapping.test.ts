import { describe, expect, it } from "vitest";
import {
  buildFmpExternalId,
  countryName,
  mapFmpEvent,
  mapFmpImpact,
  normalizeCurrency,
  parseFmpDate,
  parseFmpResponse,
} from "./fmp-mapping";

// The sample row is the one in FMP's own documentation for /stable/economic-calendar.
const DOC_ROW = {
  date: "2026-07-29 03:30:00",
  country: "SG",
  event: "Import Prices YoY (Jun)",
  currency: "SGD",
  previous: 18.5,
  estimate: 21,
  actual: 13.6,
  change: -4.9,
  impact: "Low",
  changePercentage: -26.486,
  unit: "%",
};

describe("parseFmpResponse", () => {
  it("keeps valid rows and counts malformed ones separately", () => {
    const { valid, rejected, total } = parseFmpResponse([DOC_ROW, { date: "soon", event: "x" }, { date: "2026-07-29 03:30:00" }]);
    expect(valid).toHaveLength(1);
    expect(rejected).toBe(2);
    expect(total).toBe(3);
  });

  it("throws on a non-array payload so a sync fails loudly instead of wiping data", () => {
    expect(() => parseFmpResponse({ "Error Message": "Limit Reach" })).toThrow(/Limit Reach/);
    expect(() => parseFmpResponse(null)).toThrow(/unexpected response/);
  });

  it("accepts an empty list", () => {
    expect(parseFmpResponse([]).valid).toEqual([]);
  });
});

describe("mapFmpEvent", () => {
  it("maps the documented sample row", () => {
    const raw = parseFmpResponse([DOC_ROW]).valid[0];
    const mapped = mapFmpEvent(raw, new Set())!;
    expect(mapped).toMatchObject({
      externalId: "fmp:2026-07-29-sg-import-prices-yoy-jun",
      country: "Singapore",
      currency: "SGD",
      title: "Import Prices YoY (Jun)",
      impact: "LOW",
      actual: "13.6",
      forecast: "21",
      previous: "18.5",
      unit: "%",
      status: "RELEASED",
    });
    expect(mapped.eventTime.toISOString()).toBe("2026-07-29T03:30:00.000Z");
  });

  it("leaves actual/forecast empty and status SCHEDULED for an upcoming release", () => {
    const raw = parseFmpResponse([{ ...DOC_ROW, actual: null, estimate: null }]).valid[0];
    const mapped = mapFmpEvent(raw, new Set())!;
    expect(mapped.actual).toBeUndefined();
    expect(mapped.forecast).toBeUndefined();
    expect(mapped.status).toBe("SCHEDULED");
  });

  it("treats an actual of 0 as a real value, not a missing one", () => {
    const raw = parseFmpResponse([{ ...DOC_ROW, actual: 0 }]).valid[0];
    expect(mapFmpEvent(raw, new Set())!.actual).toBe("0");
  });

  it("files bank holidays as HOLIDAY and employment/inflation by title", () => {
    const holiday = parseFmpResponse([{ ...DOC_ROW, event: "Bank Holiday", impact: "None" }]).valid[0];
    expect(mapFmpEvent(holiday, new Set())!.impact).toBe("HOLIDAY");
    const jobs = parseFmpResponse([{ ...DOC_ROW, event: "Nonfarm Payrolls (Jun)", impact: "High" }]).valid[0];
    const mapped = mapFmpEvent(jobs, new Set())!;
    expect(mapped.impact).toBe("HIGH");
    expect(mapped.category).toBe("EMPLOYMENT");
  });
});

describe("buildFmpExternalId", () => {
  const raw = parseFmpResponse([DOC_ROW]).valid[0];
  const time = new Date("2026-07-29T03:30:00Z");

  it("is stable when the release moves within its day", () => {
    const a = buildFmpExternalId(raw, time, new Set());
    const b = buildFmpExternalId(raw, new Date("2026-07-29T09:00:00Z"), new Set());
    expect(a).toBe(b);
  });

  it("disambiguates a same-day repeat instead of overwriting it", () => {
    const first = buildFmpExternalId(raw, time, new Set());
    const second = buildFmpExternalId(raw, new Date("2026-07-29T09:00:00Z"), new Set([first]));
    expect(second).not.toBe(first);
    expect(second).toContain("0900");
  });
});

describe("small helpers", () => {
  it("maps impact words and defaults to OTHER", () => {
    expect(mapFmpImpact("High")).toBe("HIGH");
    expect(mapFmpImpact(" medium ")).toBe("MEDIUM");
    expect(mapFmpImpact("None")).toBe("OTHER");
    expect(mapFmpImpact(null)).toBe("OTHER");
  });

  it("names countries and the euro area", () => {
    expect(countryName("US")).toBe("United States");
    expect(countryName("EU")).toBe("Euro Area");
    expect(countryName("")).toBe("Global");
  });

  it("only accepts real three-letter currencies", () => {
    expect(normalizeCurrency("usd")).toBe("USD");
    expect(normalizeCurrency("")).toBe("GLOBAL");
    expect(normalizeCurrency("EURO")).toBe("GLOBAL");
  });

  it("parses UTC timestamps and rejects junk", () => {
    expect(parseFmpDate("2026-07-29 03:30:00")!.toISOString()).toBe("2026-07-29T03:30:00.000Z");
    expect(parseFmpDate("2026-07-29 03:30")!.toISOString()).toBe("2026-07-29T03:30:00.000Z");
    expect(parseFmpDate("2026-13-99 03:30:00")).toBeNull();
  });
});

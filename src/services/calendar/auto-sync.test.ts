import { describe, expect, it } from "vitest";
import { AUTH_FAILURE_RETRY_MINUTES, isAuthFailure, isSyncDue, nextCheckAfter } from "./auto-sync";

describe("isSyncDue", () => {
  const now = new Date("2026-09-20T12:00:00Z");

  it("is due when the source has never synced", () => {
    expect(isSyncDue(null, now, 60)).toBe(true);
  });

  it("is not due inside the interval, so page views can't cause extra upstream calls", () => {
    expect(isSyncDue(new Date("2026-09-20T11:01:00Z"), now, 60)).toBe(false);
  });

  it("is due exactly at, and after, the interval", () => {
    expect(isSyncDue(new Date("2026-09-20T11:00:00Z"), now, 60)).toBe(true);
    expect(isSyncDue(new Date("2026-09-19T00:00:00Z"), now, 60)).toBe(true);
  });

  it("honours a custom interval", () => {
    expect(isSyncDue(new Date("2026-09-20T11:50:00Z"), now, 5)).toBe(true);
    expect(isSyncDue(new Date("2026-09-20T11:50:00Z"), now, 15)).toBe(false);
  });
});

describe("page-view due-check marker (keeps calendar views off the database between syncs)", () => {
  const now = Date.parse("2026-11-29T10:00:00Z");
  const min = 60_000;
  const result = (over: object = {}) => ({ itemsProcessed: 5, itemsFailed: 0, itemsInserted: 0, itemsUpdated: 0, itemsCancelled: 0, revisionsRecorded: 0, ...over });

  it("not due: waits until the source is due", () => {
    expect(nextCheckAfter({ status: "not_due", nextDueAt: new Date(now + 37 * min) }, now, 60)).toBe(now + 37 * min);
    // never sooner than a minute, even if the source says it is due right now
    expect(nextCheckAfter({ status: "not_due", nextDueAt: new Date(now - 5 * min) }, now, 60)).toBe(now + 1 * min);
  });

  it("a successful run waits a full interval; a failed one retries in 10 minutes", () => {
    expect(nextCheckAfter({ status: "ran", result: result(), backfilled: false }, now, 60)).toBe(now + 60 * min);
    expect(nextCheckAfter({ status: "ran", result: result({ itemsFailed: 1, errors: ["financecalendar: Finance Calendar request failed (500)"] }), backfilled: false }, now, 60)).toBe(now + 10 * min);
    expect(nextCheckAfter({ status: "failed", error: "boom" }, now, 60)).toBe(now + 10 * min);
  });

  it("a missing or refused API key backs off for hours, not minutes", () => {
    const errors = ["financecalendar: Finance Calendar now requires an API key (401) — set FINANCE_CALENDAR_API_KEY"];
    expect(isAuthFailure(errors)).toBe(true);
    expect(isAuthFailure(["financecalendar: Finance Calendar refused the API key (403) — check FINANCE_CALENDAR_API_KEY"])).toBe(true);
    expect(isAuthFailure(["financecalendar: Finance Calendar request failed (500)"])).toBe(false);
    expect(isAuthFailure(undefined)).toBe(false);
    expect(nextCheckAfter({ status: "ran", result: result({ itemsFailed: 1, errors }), backfilled: false }, now, 60)).toBe(now + AUTH_FAILURE_RETRY_MINUTES * min);
  });

  it("another process holding the claim: look again shortly", () => {
    expect(nextCheckAfter({ status: "claimed_elsewhere" }, now, 60)).toBe(now + 2 * min);
  });
});

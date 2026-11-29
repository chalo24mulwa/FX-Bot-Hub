import { describe, expect, it } from "vitest";
import { cancellationDecision, detectFieldChanges, detectDisappearedEvents } from "./revision-detection";
import type { EconomicEvent } from "@prisma/client";
import type { CalendarEventInput } from "./providers/types";

function existingRow(overrides: Partial<EconomicEvent> = {}): Pick<
  EconomicEvent,
  "forecast" | "previous" | "actual" | "eventTime" | "impact" | "status"
> {
  return {
    forecast: "3.1%",
    previous: "2.9%",
    actual: null,
    eventTime: new Date("2026-09-20T12:30:00Z"),
    impact: "HIGH",
    status: "SCHEDULED",
    ...overrides,
  };
}

function incomingEvent(overrides: Partial<CalendarEventInput> = {}): CalendarEventInput {
  return {
    externalId: "authorized:1",
    country: "United States",
    currency: "USD",
    title: "CPI y/y",
    impact: "HIGH",
    category: "INFLATION",
    eventTime: new Date("2026-09-20T12:30:00Z"),
    forecast: "3.1%",
    previous: "2.9%",
    ...overrides,
  };
}

describe("detectFieldChanges", () => {
  it("a brand-new event (existing: null) produces no revisions", () => {
    expect(detectFieldChanges(null, incomingEvent()).revisions).toEqual([]);
  });

  it("no revisions when nothing changed", () => {
    expect(detectFieldChanges(existingRow(), incomingEvent()).revisions).toEqual([]);
  });

  it("detects a forecast change", () => {
    const { revisions } = detectFieldChanges(existingRow(), incomingEvent({ forecast: "3.2%" }));
    expect(revisions).toContainEqual({ fieldChanged: "forecast", oldValue: "3.1%", newValue: "3.2%" });
  });

  it("detects an actual release and does not touch revisedPrevious", () => {
    const { revisions, revisedPreviousUpdate } = detectFieldChanges(existingRow(), incomingEvent({ actual: "3.3%" }));
    expect(revisions).toContainEqual({ fieldChanged: "actual", oldValue: null, newValue: "3.3%" });
    expect(revisedPreviousUpdate).toBeUndefined();
  });

  it("a previous-value revision is logged AND preserved in revisedPreviousUpdate", () => {
    const { revisions, revisedPreviousUpdate } = detectFieldChanges(existingRow(), incomingEvent({ previous: "3.0%" }));
    expect(revisions).toContainEqual({ fieldChanged: "previous", oldValue: "2.9%", newValue: "3.0%" });
    expect(revisedPreviousUpdate).toBe("2.9%");
  });

  it("the FIRST time previous is populated is not treated as a revision", () => {
    const { revisions, revisedPreviousUpdate } = detectFieldChanges(
      existingRow({ previous: null }),
      incomingEvent({ previous: "2.9%" })
    );
    expect(revisions).toContainEqual({ fieldChanged: "previous", oldValue: null, newValue: "2.9%" });
    expect(revisedPreviousUpdate).toBeUndefined();
  });

  it("detects a rescheduled eventTime", () => {
    const { revisions } = detectFieldChanges(existingRow(), incomingEvent({ eventTime: new Date("2026-09-21T12:30:00Z") }));
    expect(revisions.some((r) => r.fieldChanged === "eventTime")).toBe(true);
  });

  it("detects an impact reclassification", () => {
    const { revisions } = detectFieldChanges(existingRow(), incomingEvent({ impact: "MEDIUM" }));
    expect(revisions).toContainEqual({ fieldChanged: "impact", oldValue: "HIGH", newValue: "MEDIUM" });
  });

  it("a field the provider omits this pass (undefined) is never diffed or overwritten", () => {
    const { revisions } = detectFieldChanges(existingRow(), incomingEvent({ forecast: undefined }));
    expect(revisions.some((r) => r.fieldChanged === "forecast")).toBe(false);
  });
});

describe("detectDisappearedEvents", () => {
  it("flags a previously-scheduled event the provider stopped returning", () => {
    const disappeared = detectDisappearedEvents(["a", "b", "c"], new Set(["a", "c"]));
    expect(disappeared).toEqual(["b"]);
  });

  it("flags nothing when every previously-scheduled event was returned again", () => {
    expect(detectDisappearedEvents(["a", "b"], new Set(["a", "b", "c"]))).toEqual([]);
  });

  it("is a no-op with no previously-scheduled events", () => {
    expect(detectDisappearedEvents([], new Set(["a"]))).toEqual([]);
  });
});

describe("cancellationDecision (never mass-cancel on an incomplete feed response)", () => {
  it("applies a normal pass with one or two genuine disappearances", () => {
    expect(cancellationDecision({ returnedCount: 640, heldCount: 650, previouslyScheduledCount: 300, disappearedCount: 1 })).toEqual({ apply: true });
    expect(cancellationDecision({ returnedCount: 640, heldCount: 650, previouslyScheduledCount: 300, disappearedCount: 0 })).toEqual({ apply: true });
  });

  it("skips an empty response", () => {
    expect(cancellationDecision({ returnedCount: 0, heldCount: 650, previouslyScheduledCount: 300, disappearedCount: 300 })).toMatchObject({ apply: false, reason: "empty-response" });
  });

  it("skips the 13 Nov 2026 case: 2 events returned while we held hundreds", () => {
    expect(cancellationDecision({ returnedCount: 2, heldCount: 600, previouslyScheduledCount: 489, disappearedCount: 487 })).toMatchObject({ apply: false, reason: "partial-response" });
    // ...and the following days, when only one event disappeared but the response was still 2 rows.
    expect(cancellationDecision({ returnedCount: 2, heldCount: 300, previouslyScheduledCount: 3, disappearedCount: 1 })).toMatchObject({ apply: false, reason: "partial-response" });
  });

  it("skips the 20 Oct 2026 case: 134 returned of ~650 held, 54 disappeared", () => {
    expect(cancellationDecision({ returnedCount: 134, heldCount: 650, previouslyScheduledCount: 300, disappearedCount: 54 })).toMatchObject({ apply: false, reason: "partial-response" });
  });

  it("skips a burst of disappearances even when the response size looks normal", () => {
    expect(cancellationDecision({ returnedCount: 600, heldCount: 650, previouslyScheduledCount: 300, disappearedCount: 40 })).toMatchObject({ apply: false, reason: "too-many" });
    expect(cancellationDecision({ returnedCount: 600, heldCount: 650, previouslyScheduledCount: 300, disappearedCount: 30 })).toEqual({ apply: true });
  });

  it("a brand-new source (nothing held yet) is judged on the burst rule only", () => {
    expect(cancellationDecision({ returnedCount: 5, heldCount: 0, previouslyScheduledCount: 0, disappearedCount: 0 })).toEqual({ apply: true });
  });
});

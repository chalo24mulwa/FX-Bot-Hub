import { mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const createMany = vi.fn(async (_args: unknown) => ({ count: 0 }));
const create = vi.fn(async (_args: unknown) => ({}));
const productUpdateMany = vi.fn(async (_args: unknown) => ({ count: 1 }));
const postUpdateMany = vi.fn(async (_args: unknown) => ({ count: 1 }));
vi.mock("@/lib/db", () => ({
  db: {
    analyticsEvent: { createMany: (a: unknown) => createMany(a), create: (a: unknown) => create(a) },
    product: { updateMany: (a: unknown) => productUpdateMany(a) },
    communityPost: { updateMany: (a: unknown) => postUpdateMany(a) },
  },
}));

const dir = mkdtempSync(path.join(tmpdir(), "nuru-analytics-"));
process.env.CACHE_DIR = dir;

const buffer = await import("./buffer");
const { isLikelyBot } = await import("./bots");

beforeEach(() => {
  vi.clearAllMocks();
  delete process.env.CACHE_MEMORY_DISABLED;
  for (const f of readdirSync(dir)) rmSync(path.join(dir, f), { force: true });
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe("isLikelyBot", () => {
  it("recognises crawlers, link previews, monitors and scripts", () => {
    for (const ua of [
      "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
      "Mozilla/5.0 (compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm)",
      "facebookexternalhit/1.1",
      "WhatsApp/2.23.20.0",
      "Mozilla/5.0 (compatible; AhrefsBot/7.0)",
      "curl/8.4.0",
      "python-requests/2.31",
      "UptimeRobot/2.0",
      "",
    ]) {
      expect(isLikelyBot(ua), ua).toBe(true);
    }
  });

  it("counts real browsers (and the headless browser the end-to-end suite uses)", () => {
    for (const ua of [
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
      "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1",
      "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36",
      "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/131.0.0.0 Safari/537.36",
    ]) {
      expect(isLikelyBot(ua), ua).toBe(false);
    }
    expect(isLikelyBot(null)).toBe(false); // no request at all
  });
});

describe("shouldFlush", () => {
  const now = 10_000_000;
  it("does nothing with nothing pending", () => {
    expect(buffer.shouldFlush({ oldestPendingAt: null, lastDbActivityAt: now, now })).toBe(false);
  });
  it("rides along while the database is awake", () => {
    expect(buffer.shouldFlush({ oldestPendingAt: now - 1000, lastDbActivityAt: now - 60_000, now })).toBe(true);
  });
  it("waits while the database sleeps, until the oldest record is two hours old", () => {
    expect(buffer.shouldFlush({ oldestPendingAt: now - 60_000, lastDbActivityAt: 0, now })).toBe(false);
    expect(buffer.shouldFlush({ oldestPendingAt: now - buffer.FLUSH_MAX_DELAY_MS, lastDbActivityAt: 0, now })).toBe(true);
  });
});

describe("aggregate / parseBuffer", () => {
  it("batches events with their original time and sums counter bumps per row", () => {
    const { events, productViews, postViews } = buffer.aggregate([
      { kind: "event", at: 1_700_000_000_000, type: "PRODUCT_VIEW", productId: "p1" },
      { kind: "productView", at: 1, productId: "p1" },
      { kind: "productView", at: 2, productId: "p1" },
      { kind: "productView", at: 3, productId: "p2" },
      { kind: "postView", at: 4, postId: "c1" },
    ]);
    expect(events).toHaveLength(1);
    expect(events[0].createdAt).toEqual(new Date(1_700_000_000_000));
    expect([...productViews]).toEqual([["p1", 2], ["p2", 1]]);
    expect([...postViews]).toEqual([["c1", 1]]);
  });

  it("skips torn or foreign lines", () => {
    const text = `${JSON.stringify({ kind: "productView", at: 1, productId: "p" })}\n{"kind":"productVi\nnot json\n${JSON.stringify({ kind: "other", at: 2 })}\n`;
    expect(buffer.parseBuffer(text)).toEqual([{ kind: "productView", at: 1, productId: "p" }]);
  });
});

describe("deferred writes", () => {
  it("appends to disk instead of writing, then writes everything in one batch on flush", async () => {
    await buffer.recordAnalytics({ kind: "event", at: Date.now(), type: "CALENDAR_VIEW" });
    await buffer.recordAnalytics({ kind: "productView", at: Date.now(), productId: "p1" });
    await buffer.recordAnalytics({ kind: "productView", at: Date.now(), productId: "p1" });
    expect(createMany).not.toHaveBeenCalled();
    expect(productUpdateMany).not.toHaveBeenCalled();

    await buffer.flushAnalyticsBuffer();
    expect(createMany).toHaveBeenCalledTimes(1);
    expect(productUpdateMany).toHaveBeenCalledWith({ where: { id: "p1" }, data: { viewCount: { increment: 2 } } });
    expect(readdirSync(dir).filter((f) => f.startsWith("analytics-"))).toEqual([]);
  });

  it("a failed batch is kept for the next attempt", async () => {
    await buffer.recordAnalytics({ kind: "productView", at: Date.now(), productId: "p9" });
    productUpdateMany.mockRejectedValueOnce(new Error("db down"));
    await buffer.flushAnalyticsBuffer();
    expect(readdirSync(dir).some((f) => f.startsWith("analytics-buffer-retry-"))).toBe(true);
    await buffer.flushAnalyticsBuffer();
    expect(productUpdateMany).toHaveBeenCalledTimes(2);
    expect(readdirSync(dir).filter((f) => f.startsWith("analytics-"))).toEqual([]);
  });

  it("one bad event doesn't block the batch", async () => {
    writeFileSync(
      path.join(dir, `analytics-buffer-1-${Date.now()}.jsonl`),
      [{ kind: "event", at: 1, type: "SEARCH" }, { kind: "event", at: 2, type: "PRODUCT_VIEW", productId: "gone" }].map((r) => JSON.stringify(r)).join("\n") + "\n",
    );
    createMany.mockRejectedValueOnce(new Error("foreign key"));
    create.mockRejectedValueOnce(new Error("foreign key"));
    await buffer.flushAnalyticsBuffer();
    expect(create).toHaveBeenCalledTimes(2);
    expect(readdirSync(dir).filter((f) => f.startsWith("analytics-"))).toEqual([]);
  });

  it("writes immediately when the disk cache is off (end-to-end suite)", async () => {
    process.env.CACHE_MEMORY_DISABLED = "true";
    await buffer.recordAnalytics({ kind: "postView", at: Date.now(), postId: "c1" });
    expect(postUpdateMany).toHaveBeenCalledWith({ where: { id: "c1", status: "PUBLISHED" }, data: { viewCount: { increment: 1 } } });
  });
});

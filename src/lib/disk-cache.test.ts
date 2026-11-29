import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/redis", () => ({
  redis: {},
  redisReady: () => false,
  withRedisTimeout: <T,>(p: Promise<T>) => p,
  REDIS_FAST_TIMEOUT_MS: 250,
}));
// The analytics buffer rides along with cache refreshes; it isn't what's under test here.
vi.mock("@/lib/analytics/buffer", () => ({ maybeFlush: async () => undefined, noteDatabaseActivity: () => undefined }));

const dir = mkdtempSync(path.join(tmpdir(), "nuru-disk-cache-"));
process.env.CACHE_DIR = dir;

const { diskCacheEnabled, diskGet, diskInvalidatePrefix, diskSet, diskVersion, fileNameFor, safeKey } = await import("./disk-cache");
const { cacheWrap, invalidateCachePrefix } = await import("./cache");

/** Simulates Hostinger stopping this process and starting a new one: memory is gone, the disk stays. */
function restartProcess() {
  globalThis.__memoryCache?.entries.clear();
}

beforeEach(() => {
  delete process.env.CACHE_MEMORY_DISABLED;
  restartProcess();
  for (const f of readdirSync(dir)) rmSync(path.join(dir, f), { force: true });
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe("disk cache files", () => {
  it("is on when a test points CACHE_DIR at its own directory", () => {
    expect(diskCacheEnabled()).toBe(true);
  });

  it("keeps a file-safe, prefix-preserving name and a hash so different keys never share a file", () => {
    expect(safeKey("marketplace:list:{\"q\":\"a b\"}")).toBe("marketplace~list~__q_~_a_b__");
    expect(fileNameFor("product:slug:a").startsWith("product~slug~a__")).toBe(true);
    expect(fileNameFor("a:b")).not.toBe(fileNameFor("a_b"));
  });

  it("round-trips values with their types (Dates stay Dates) and reports a version", async () => {
    const when = new Date("2026-11-29T10:00:00Z");
    const version = await diskSet("t:date", { value: { when, n: 1 }, freshUntil: 1, staleUntil: 2 });
    expect(version).toBeTypeOf("number");
    const got = await diskGet("t:date");
    expect(got?.value).toEqual({ when, n: 1 });
    expect((got?.value as { when: Date }).when).toBeInstanceOf(Date);
    expect(await diskVersion("t:date")).toBe(version);
    expect(await diskGet("t:missing")).toBeNull();
  });

  it("prefix invalidation removes only matching keys", async () => {
    await diskSet("calendar-events:a", { value: 1, freshUntil: 0, staleUntil: 0 });
    await diskSet("calendar-currencies", { value: 2, freshUntil: 0, staleUntil: 0 });
    await diskSet("brokers:list", { value: 3, freshUntil: 0, staleUntil: 0 });
    diskInvalidatePrefix(["calendar-"]);
    expect(await diskGet("calendar-events:a")).toBeNull();
    expect(await diskGet("calendar-currencies")).toBeNull();
    expect((await diskGet("brokers:list"))?.value).toBe(3);
  });
});

describe("cacheWrap with the disk tier", () => {
  it("serves a value computed before a process restart without recomputing it", async () => {
    const compute = vi.fn(async () => ({ rows: [1, 2, 3] }));
    expect(await cacheWrap("t:restart", 600, compute)).toEqual({ rows: [1, 2, 3] });
    restartProcess();
    expect(await cacheWrap("t:restart", 600, compute)).toEqual({ rows: [1, 2, 3] });
    expect(compute).toHaveBeenCalledTimes(1);
  });

  it("an invalidation by another process (file deleted) is seen on this process's next read", async () => {
    let n = 0;
    const compute = vi.fn(async () => ++n);
    expect(await cacheWrap("t:shared", 600, compute)).toBe(1);
    expect(await cacheWrap("t:shared", 600, compute)).toBe(1); // memory hit, file unchanged
    diskInvalidatePrefix(["t:shared"]); // what another process's writer does
    expect(await cacheWrap("t:shared", 600, compute)).toBe(2);
  });

  it("a refresh written by another process replaces this process's copy", async () => {
    const compute = vi.fn(async () => "old");
    expect(await cacheWrap("t:refresh", 600, compute)).toBe("old");
    await new Promise((r) => setTimeout(r, 15)); // a different mtime
    await diskSet("t:refresh", { value: "new", freshUntil: Date.now() + 60_000, staleUntil: Date.now() + 120_000 });
    expect(await cacheWrap("t:refresh", 600, compute)).toBe("new");
    expect(compute).toHaveBeenCalledTimes(1);
  });

  it("invalidateCachePrefix clears memory and disk", async () => {
    const compute = vi.fn(async () => Math.random());
    const first = await cacheWrap("t:inv:1", 600, compute);
    invalidateCachePrefix("t:inv:");
    restartProcess();
    expect(await cacheWrap("t:inv:1", 600, compute)).not.toBe(first);
  });

  it("is skipped entirely when the memory cache is disabled (end-to-end suite)", async () => {
    process.env.CACHE_MEMORY_DISABLED = "true";
    const compute = vi.fn(async () => 1);
    await cacheWrap("t:off", 600, compute);
    await cacheWrap("t:off", 600, compute);
    expect(compute).toHaveBeenCalledTimes(2);
    expect(readdirSync(dir).some((f) => f.startsWith("t~off"))).toBe(false);
  });
});

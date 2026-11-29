import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "./e2e",
  globalSetup: "./e2e/global-setup.ts",
  fullyParallel: true,
  retries: process.env.CI ? 2 : 0,
  reporter: "list",
  use: {
    baseURL: "http://localhost:3000",
    trace: "on-first-retry",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    command: "npm run build && npm run start",
    url: "http://localhost:3000",
    reuseExistingServer: !process.env.CI,
    // The calendar page normally triggers a background sync from the live
    // Finance Calendar API; a test run must never call an external service
    // or change calendar rows under the specs' feet.
    // PARTNERSHIP_ALLOW_MANUAL_PAYMENT_COMMISSIONS: the e2e build runs in
    // production mode with the `manual` payment provider, whose orders never
    // earn Partner commission on the live site. Tests only.
    // STORAGE_*: blank on purpose, so uploads use the built-in database storage exactly as production does
    // today (no bucket). That makes real file uploads testable in CI, which has no MinIO. The public base
    // URL is inlined at build time, so it has to be blank for the build too (this env covers both commands).
    env: {
      ECONOMIC_CALENDAR_AUTO_SYNC: "false",
      PARTNERSHIP_ALLOW_MANUAL_PAYMENT_COMMISSIONS: "true",
      STORAGE_ACCESS_KEY_ID: "",
      STORAGE_SECRET_ACCESS_KEY: "",
      NEXT_PUBLIC_STORAGE_PUBLIC_BASE_URL: "",
      // The specs write to the database directly and read it straight back, so the in-process page cache (src/lib/cache.ts) and the
      // background warmers are off for the suite; the cache itself is covered by src/lib/cache.test.ts.
      CACHE_MEMORY_DISABLED: "true",
      DISABLE_WARMUP: "true",
      // Empty ids switch the tawk.to live chat off for the test build, so no spec loads a third-party script
      // (src/lib/support/live-chat.ts). Inlined at build time, so this must be set for the build command too — it is.
      NEXT_PUBLIC_TAWK_PROPERTY_ID: "",
      NEXT_PUBLIC_TAWK_WIDGET_ID: "",
      // No live market data in tests (CI has no key either): the homepage chart shows its "not connected" panel at once.
      // A local .env may hold the production Twelve Data key — its free plan allows 800 requests a day and 8 a minute, and the
      // suite opens the homepage dozens of times uncached, which used up the live site's daily allowance on 29 Nov 2026. The
      // chart filling in seconds after load also changed the page height mid-test (mobile-utility-bar.spec.ts).
      MARKET_DATA_API_KEY: "",
    },
    timeout: 120_000,
  },
});

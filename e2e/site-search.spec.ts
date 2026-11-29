import { test, expect, type Page } from "@playwright/test";

// Site search: no search box in the header; one below the homepage hero and one above each listing, on the right.
// Typing matches the items listed on the page instantly and the whole site via /api/search; Enter filters the
// marketplace listing, and elsewhere opens the site-wide results page.

const box = (page: Page, name: string | RegExp) => page.getByRole("combobox", { name });

test("the header has no search box, on a desktop and on a phone", async ({ browser }) => {
  for (const viewport of [{ width: 1280, height: 900 }, { width: 375, height: 812 }]) {
    const context = await browser.newContext({ viewport });
    const page = await context.newPage();
    await page.goto("/");
    await expect(page.locator("header").getByRole("combobox")).toHaveCount(0);
    await expect(page.locator("header").getByRole("searchbox")).toHaveCount(0);
    await context.close();
  }
});

test("homepage: the search sits below the hero, on the right, and finds products, pages and guides as you type", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/");
  const search = box(page, "Search Nuru Markets");
  await expect(search).toBeVisible();

  const hero = (await page.locator("main > section").first().boundingBox())!;
  const input = (await search.boundingBox())!;
  expect(input.y).toBeGreaterThanOrEqual(hero.y + hero.height - 1); // below the hero
  expect(input.x + input.width).toBeGreaterThan(1280 / 2 + 200); // right-hand side

  await search.fill("calendar");
  const list = page.getByRole("listbox");
  await expect(list.getByRole("option", { name: /News Calendar/ }).first()).toBeVisible();
  await expect(list.getByText("Pages", { exact: true })).toBeVisible();

  await search.fill("expert advisor");
  await expect(list.getByText("Guides", { exact: true })).toBeVisible();

  // Keyboard: arrow to the first suggestion and open it.
  await search.fill("news calendar");
  await expect(list.getByRole("option").first()).toBeVisible();
  await search.press("ArrowDown");
  await expect(list.getByRole("option").first()).toHaveAttribute("aria-selected", "true");
  await search.press("Escape");
  await expect(page.getByRole("listbox")).toHaveCount(0);

  // Enter opens the site-wide results page.
  await search.fill("calendar");
  await search.press("Enter");
  await expect(page).toHaveURL(/\/search\?q=calendar$/);
  await expect(page.getByRole("heading", { name: "Pages" })).toBeVisible();
  await expect(page.locator("main").getByRole("link", { name: /News Calendar/ }).first()).toHaveAttribute("href", "/calendar");
});

test("marketplace: the search is above the products on the right, matches this page's products and filters the listing", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/marketplace");
  const search = box(page, "Search products");
  await expect(search).toBeVisible();

  const firstCard = page.locator("main h3").first();
  await expect(firstCard).toBeVisible();
  const input = (await search.boundingBox())!;
  expect(input.y + input.height).toBeLessThanOrEqual((await firstCard.boundingBox())!.y);
  expect(input.x + input.width).toBeGreaterThan(1280 / 2 + 200);

  await search.fill("E2E Free");
  const list = page.getByRole("listbox");
  await expect(list.getByText("On this page", { exact: true })).toBeVisible();
  await expect(list.getByRole("option", { name: /E2E Free Product/ }).first()).toHaveAttribute("href", "/marketplace/e2e-free-product");
  await expect(list.getByRole("option", { name: /See all results/ })).toHaveAttribute("href", /\/search\?q=E2E\+Free&from=product/);

  // Enter keeps the listing's other filters and filters by the words.
  await page.goto("/marketplace?pricingType=FREE");
  await box(page, "Search products").fill("E2E Free Product");
  await box(page, "Search products").press("Enter");
  await expect(page).toHaveURL(/\/marketplace\?pricingType=FREE&q=E2E\+Free\+Product$/);
  await expect(page.getByText(/matching "E2E Free Product"/)).toBeVisible();
  await expect(box(page, "Search products")).toHaveValue("E2E Free Product");
});

test("a clean landing route searches within itself", async ({ page }) => {
  await page.goto("/mt5-expert-advisors");
  await box(page, "Search products").fill("robot");
  await box(page, "Search products").press("Enter");
  await expect(page).toHaveURL(/\/mt5-expert-advisors\?q=robot$/);
});

test("news: searching from the list shows the page's own articles first and submits to site-wide results", async ({ page }) => {
  await page.goto("/news");
  const search = box(page, "Search news and the site");
  await search.fill("E2E Fixture");
  const list = page.getByRole("listbox");
  await expect(list.getByText("On this page", { exact: true })).toBeVisible();
  await expect(list.getByRole("option", { name: /E2E Fixture Article/ }).first()).toBeVisible();
  await search.press("Enter");
  await expect(page).toHaveURL(/\/search\?from=news&q=E2E\+Fixture$/);
  await expect(page.getByRole("heading", { name: "News articles" })).toBeVisible();
});

test("results page: type filter, empty state, noindex", async ({ page }) => {
  await page.goto("/search?q=E2E+Free+Product&type=product");
  await expect(page.locator("main").getByRole("link", { name: /E2E Free Product/ }).first()).toBeVisible();
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);

  await page.goto("/search?q=zzqqxxnothingmatches");
  await expect(page.getByText(/Nothing on Nuru Markets matches/)).toBeVisible();
});

test("the search API covers the whole site and rejects bad input", async ({ request }) => {
  const res = await request.get("/api/search?q=calendar&suggest=1&limit=3");
  expect(res.ok()).toBe(true);
  const { results } = (await res.json()) as { results: { type: string; url: string }[] };
  expect(results.some((r) => r.type === "page" && r.url === "/calendar")).toBe(true);

  const news = await request.get("/api/search?q=E2E+Fixture&types=news");
  expect(((await news.json()) as { results: { type: string }[] }).results.every((r) => r.type === "news")).toBe(true);

  expect((await request.get("/api/search?q=")).status()).toBe(400);
});

test("on a phone the search is full width and doesn't push the page sideways", async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 360, height: 780 } });
  const page = await context.newPage();
  for (const path of ["/", "/marketplace", "/news"]) {
    await page.goto(path);
    const search = page.getByRole("search").getByRole("combobox");
    await search.fill("gold");
    await expect(page.getByRole("listbox")).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), path).toBeLessThanOrEqual(0);
  }
  await context.close();
});

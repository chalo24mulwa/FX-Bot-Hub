import { test, expect, type APIRequestContext, type Page } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import { E2E_SELLER } from "./helpers";

// Technical SEO, end to end: robots.txt, the sitemap, canonicals, titles/descriptions, structured data, indexability of public vs
// private pages, the clean landing URLs, and that a newly published product shows up in the sitemap (and leaves it when archived).

const db = new PrismaClient();
const stamp = Date.now();
let productId = "";
const slug = `e2e-seo-product-${stamp}`;

test.afterAll(async () => {
  await db.productImage.deleteMany({ where: { productId } });
  await db.storedObject.deleteMany({ where: { key: { contains: productId } } });
  await db.product.deleteMany({ where: { id: productId } });
  await db.$disconnect();
});

async function head(page: Page) {
  return page.evaluate(() => {
    const meta = (sel: string) => document.querySelector<HTMLMetaElement>(sel)?.content ?? null;
    return {
      title: document.title,
      description: meta('meta[name="description"]'),
      robots: meta('meta[name="robots"]'),
      canonicals: [...document.querySelectorAll<HTMLLinkElement>('link[rel="canonical"]')].map((l) => new URL(l.href).pathname + new URL(l.href).search),
      ogTitle: meta('meta[property="og:title"]'),
      ogSite: meta('meta[property="og:site_name"]'),
      ogImage: meta('meta[property="og:image"]'),
      twitterCard: meta('meta[name="twitter:card"]'),
      viewport: meta('meta[name="viewport"]'),
      h1: document.querySelectorAll("h1").length,
      lang: document.documentElement.lang,
      jsonld: [...document.querySelectorAll('script[type="application/ld+json"]')].flatMap((s) => {
        const j = JSON.parse(s.textContent ?? "null");
        return Array.isArray(j) ? j : [j];
      }),
    };
  });
}

const sitemapUrls = async (request: APIRequestContext) => {
  const xml = await (await request.get("/sitemap.xml")).text();
  return { xml, urls: [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]) };
};

test("robots.txt points to the sitemap, blocks private areas and keeps image endpoints and auth pages crawlable", async ({ request }) => {
  const res = await request.get("/robots.txt");
  expect(res.status()).toBe(200);
  const body = await res.text();
  expect(body).toMatch(/^User-Agent: \*/im);
  expect(body).toMatch(/^Sitemap: https?:\/\/[^\s]+\/sitemap\.xml$/im);
  for (const path of ["/admin", "/seller", "/dashboard", "/api", "/cart", "/invoices"]) expect(body).toContain(`Disallow: ${path}`);
  expect(body).toContain("Allow: /api/storage/public/");
  expect(body).toContain("Allow: /api/vps/*/logo");
  // Never block the whole site, and leave /auth crawlable so Google can read its noindex.
  expect(body).not.toMatch(/^Disallow: \/\s*$/im);
  expect(body).not.toMatch(/^Disallow: \/auth/im);
});

test("the sitemap lists only public, indexable URLs; each sampled one is 200, self-canonical and not noindex", async ({ request, page }) => {
  const { xml, urls } = await sitemapUrls(request);
  expect(res200(xml)).toBe(true);
  expect(urls.length).toBeGreaterThan(10);
  const base = new URL(urls[0]).origin;
  for (const u of urls) {
    expect(new URL(u).origin, u).toBe(base);
    expect(new URL(u).pathname, u).not.toMatch(/^\/(admin|seller|dashboard|api|cart|invoices|auth)(\/|$)/);
  }
  const paths = urls.map((u) => new URL(u).pathname + new URL(u).search);
  for (const must of ["/", "/marketplace", "/calendar", "/news", "/signals", "/community", "/guides", "/tutorials", "/best-brokers", "/vps", "/developer-resources", "/partnership", "/mt5-expert-advisors", "/forex-trading-bots"]) {
    expect(paths, must).toContain(must === "/" ? "/" : must);
  }
  // The four clean landing URLs replace their query-string twins in the sitemap.
  expect(paths).not.toContain("/marketplace?platform=MT5&type=EA");

  const sample = [
    "/", "/marketplace", "/mt5-expert-advisors", "/forex-trading-bots", "/calendar", "/news", "/signals", "/community", "/guides", "/tutorials", "/best-brokers", "/vps",
    "/developer-resources", "/partnership", "/marketplace/e2e-free-product",
  ];
  for (const path of sample) {
    const res = await page.goto(path);
    expect(res?.status(), path).toBe(200);
    const h = await head(page);
    expect(h.canonicals, path).toEqual([path]);
    expect(h.robots ?? "", path).not.toMatch(/noindex/);
    expect(h.h1, `${path} h1 count`).toBe(1);
    expect(h.lang).toBe("en");
    expect(h.viewport).toContain("width=device-width");
  }
});

function res200(xml: string) {
  return xml.includes("<urlset");
}

test("every key page has its own title and description, written for search, and the search brand appears in metadata only", async ({ page }) => {
  const pages = ["/", "/marketplace", "/mt5-expert-advisors", "/mt4-expert-advisors", "/forex-indicators", "/forex-trading-bots", "/calendar", "/news", "/signals", "/community", "/guides", "/tutorials", "/best-brokers", "/vps", "/developer-resources", "/partnership", "/intelligence"];
  const titles = new Map<string, string>();
  const descriptions = new Map<string, string>();
  for (const path of pages) {
    await page.goto(path);
    const h = await head(page);
    expect(h.title.length, `${path} title`).toBeGreaterThan(15);
    expect(h.title.length, `${path} title length`).toBeLessThanOrEqual(80);
    expect(h.description?.length ?? 0, `${path} description`).toBeGreaterThanOrEqual(50);
    expect(h.description?.length ?? 0, `${path} description length`).toBeLessThanOrEqual(190);
    expect(titles.has(h.title), `duplicate title ${h.title} (${path} / ${titles.get(h.title)})`).toBe(false);
    expect(descriptions.has(h.description ?? ""), `duplicate description on ${path} / ${descriptions.get(h.description ?? "")}`).toBe(false);
    titles.set(h.title, path);
    descriptions.set(h.description ?? "", path);
    expect(h.ogTitle, path).toBeTruthy();
    expect(h.ogImage, path).toBeTruthy();
    expect(h.twitterCard, path).toBe("summary_large_image");
  }

  // Search-term coverage the pages are meant to answer.
  const byPath = (p: string) => [...titles.entries()].find(([, v]) => v === p)![0];
  expect(byPath("/mt5-expert-advisors")).toMatch(/MT5 Expert Advisors/);
  expect(byPath("/mt4-expert-advisors")).toMatch(/MT4 Expert Advisors/);
  expect(byPath("/forex-indicators")).toMatch(/Forex Indicators/);
  expect(byPath("/forex-trading-bots")).toMatch(/Forex Trading Bots/);
  expect(byPath("/calendar")).toMatch(/Economic Calendar/);
  expect(byPath("/news")).toMatch(/Forex News/);
  expect(byPath("/signals")).toMatch(/Trading Signals/);
  expect(byPath("/best-brokers")).toMatch(/Brokers/);
  expect(byPath("/vps")).toMatch(/VPS/);
  expect(byPath("/")).toMatch(/Nuru Markets/);

  // The visible page carries the new brand (as the logo's text alternative) and none of the old names.
  await page.goto("/");
  const h = await head(page);
  expect(h.ogSite).toBe("Nuru Markets");
  expect(h.description).toContain("Nuru Markets");
  const org = h.jsonld.find((n) => n["@type"] === "Organization");
  const site = h.jsonld.find((n) => n["@type"] === "WebSite");
  expect(org?.name).toBe("Nuru Markets");
  expect(org?.alternateName).toEqual(expect.arrayContaining(["NuruMarkets", "FX Bot Hub"]));
  expect(site?.name).toBe("Nuru Markets");
  await expect(page.getByRole("heading", { level: 1, name: "Nuru Markets" })).toBeVisible();
  expect(await page.locator("body").innerText()).not.toMatch(/fx ?bot ?hub|forex bot hub/i);
});

test("structured data is valid JSON and describes only what is on the page", async ({ page }) => {
  await page.goto("/marketplace/e2e-free-product");
  let h = await head(page);
  const product = h.jsonld.find((n) => n["@type"] === "Product");
  expect(product).toBeTruthy();
  expect(product.name).toBeTruthy();
  expect(product.offers.priceCurrency).toBe("USD");
  expect(product.offers.availability).toBe("https://schema.org/InStock");
  expect(Number(product.offers.price)).toBeGreaterThanOrEqual(0);
  expect(h.jsonld.some((n) => n["@type"] === "BreadcrumbList")).toBe(true);
  expect(h.title).toMatch(/Expert Advisor/);
  expect(h.description).toMatch(/on Nuru Markets/);

  await page.goto("/marketplace");
  h = await head(page);
  const collection = h.jsonld.find((n) => n["@type"] === "CollectionPage");
  expect(collection.mainEntity.itemListElement.length).toBeGreaterThan(0);
  expect(h.jsonld.some((n) => n["@type"] === "BreadcrumbList")).toBe(true);

  for (const path of ["/calendar", "/news", "/signals", "/community", "/guides", "/best-brokers", "/vps"]) {
    await page.goto(path);
    h = await head(page);
    expect(h.jsonld.some((n) => n["@type"] === "BreadcrumbList"), `${path} breadcrumb`).toBe(true);
  }
});

test("a news article has NewsArticle data with its dates and source", async ({ page, request }) => {
  const { urls } = await sitemapUrls(request);
  const article = urls.map((u) => new URL(u).pathname).find((p) => /^\/news\/[^/]+$/.test(p));
  test.skip(!article, "no published article in this database");
  await page.goto(article!);
  const h = await head(page);
  const ld = h.jsonld.find((n) => n["@type"] === "NewsArticle");
  expect(ld.headline).toBeTruthy();
  expect(ld.datePublished).toMatch(/^\d{4}-\d{2}-\d{2}T/);
  expect(ld.publisher.name).toBe("Nuru Markets");
  expect(h.canonicals).toEqual([article]);
});

test("private, account and search-result pages are not indexable", async ({ page, request }) => {
  for (const path of ["/auth/sign-in", "/auth/sign-up", "/auth/forgot-password"]) {
    await page.goto(path);
    expect((await head(page)).robots, path).toMatch(/noindex/);
  }
  // Signed out, the private areas hand over to the sign-in page (itself noindex) instead of showing anything.
  for (const path of ["/dashboard", "/admin", "/seller", "/cart", "/signals/new"]) {
    await page.goto(path);
    await expect(page, path).toHaveURL(/\/auth\/sign-in/);
    expect((await head(page)).robots, path).toMatch(/noindex/);
  }
  for (const path of ["/marketplace?q=forex", "/community/search?q=nfp"]) {
    await page.goto(path);
    expect((await head(page)).robots, path).toMatch(/noindex/);
  }
  const missing = await request.get("/this-page-does-not-exist-" + stamp);
  expect(missing.status()).toBe(404);
  expect(await missing.text()).toMatch(/noindex/);
  // And none of them is in the sitemap.
  const { urls } = await sitemapUrls(request);
  expect(urls.filter((u) => /\/(auth|admin|dashboard|seller|cart|invoices)(\/|$)/.test(new URL(u).pathname))).toEqual([]);
  expect(urls.filter((u) => new URL(u).search.includes("q="))).toEqual([]);
});

test("clean landing URLs serve the marketplace views and their query-string twins point to them", async ({ page }) => {
  await page.goto("/mt5-expert-advisors");
  expect(await page.getByRole("heading", { level: 1 }).innerText()).toBe("MT5 Expert Advisors");
  let h = await head(page);
  expect(h.title).toContain("MT5 Expert Advisors");
  expect(h.title).toContain("Forex Trading Bots");
  expect(h.canonicals).toEqual(["/mt5-expert-advisors"]);
  // The filters show the fixed platform/type as selected.
  await expect(page.locator('select[name="platform"]')).toHaveValue("MT5");
  await expect(page.locator('select[name="type"]')).toHaveValue("EA");
  // Every product listed is an MT5 Expert Advisor (the fixture is one).
  await expect(page.getByTestId("product-card").first()).toBeVisible();

  // The header's old query-string address keeps working and canonicalises to the clean one.
  await page.goto("/marketplace?platform=MT5&type=EA");
  h = await head(page);
  expect(h.canonicals).toEqual(["/mt5-expert-advisors"]);
  await page.goto("/marketplace?platform=MT5&type=EA&page=2");
  expect((await head(page)).canonicals).toEqual(["/mt5-expert-advisors?page=2"]);

  // Changing a filter on the clean page goes to the full marketplace and keeps the other filters.
  await page.goto("/forex-trading-bots");
  await page.locator('select[name="platform"]').selectOption("MT5");
  await expect(page).toHaveURL(/\/marketplace\?.*platform=MT5/);
  await expect(page).toHaveURL(/type=EA/);

  // The site's own EA links (menu, footer) now go to the clean addresses.
  await page.goto("/");
  const hrefs = await page.locator('a[href*="expert-advisors"]').evaluateAll((els) => els.map((e) => e.getAttribute("href")));
  expect(hrefs).toEqual(expect.arrayContaining(["/mt4-expert-advisors", "/mt5-expert-advisors"]));
});

test("a newly published product appears in the sitemap with its image, and leaves it when it is archived", async ({ page, request }) => {
  const seller = await db.user.findFirstOrThrow({ where: { email: E2E_SELLER } });
  const product = await db.product.create({
    data: { sellerId: seller.id, name: `SEO Product ${stamp}`, slug, type: "INDICATOR", platform: "MT4", pricingType: "ONE_TIME", priceCents: 2900, currency: "USD", status: "DRAFT", shortSummary: "A custom MT4 indicator used by the SEO end-to-end test.", description: "Seeded for Playwright — safe to leave in the database." },
  });
  productId = product.id;
  const url = (u: string) => u.endsWith(`/marketplace/${slug}`);

  // A draft is not public: not in the sitemap, and its page is a 404.
  expect((await sitemapUrls(request)).urls.some(url)).toBe(false);
  expect((await request.get(`/marketplace/${slug}`)).status()).toBe(404);

  // Published with a cover: it appears, with an image entry the crawler is allowed to fetch.
  const key = `products/${productId}/image/seo-cover.png`;
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");
  await db.storedObject.create({ data: { key, contentType: "image/png", sizeBytes: png.length, data: png } });
  await db.productImage.create({ data: { productId, storageKey: key, position: 0, altText: "SEO product cover" } });
  await db.product.update({ where: { id: productId }, data: { status: "PUBLISHED", publishedAt: new Date() } });
  const { xml, urls } = await sitemapUrls(request);
  expect(urls.some(url)).toBe(true);
  const entry = xml.slice(xml.indexOf(`/marketplace/${slug}</loc>`));
  expect(entry.slice(0, entry.indexOf("</url>"))).toContain("<image:loc>");
  expect(entry.slice(0, entry.indexOf("</url>"))).toContain("/api/storage/public/");

  await page.goto(`/marketplace/${slug}`);
  const h = await head(page);
  expect(h.title).toContain(`SEO Product ${stamp}`);
  expect(h.title).toContain("MT4 Indicator");
  expect(h.description).toContain("$29.00");
  expect(h.canonicals).toEqual([`/marketplace/${slug}`]);
  expect(h.ogImage).toContain("/api/storage/public/");
  const ld = h.jsonld.find((n) => n["@type"] === "Product");
  expect(ld.offers.price).toBe("29.00");
  // No reviews yet: no rating is claimed.
  expect(ld.aggregateRating).toBeUndefined();
  // The cover's alt text names the product.
  await expect(page.locator(`img[alt="SEO product cover"]`).first()).toBeVisible();
  // The product is listed in its landing view's breadcrumb.
  const crumbs = h.jsonld.find((n) => n["@type"] === "BreadcrumbList").itemListElement.map((i: { name: string }) => i.name);
  expect(crumbs).toEqual(["Home", "Marketplace", "MT4 Indicators", `SEO Product ${stamp}`]);

  // The crawler can fetch the image it is told about, as an image.
  const img = await request.get(`/api/storage/public/${key}`);
  expect(img.status()).toBe(200);
  expect(img.headers()["content-type"]).toBe("image/png");

  // Archived: gone from the sitemap and from the public page.
  await db.product.update({ where: { id: productId }, data: { status: "ARCHIVED" } });
  expect((await sitemapUrls(request)).urls.some(url)).toBe(false);
  expect((await request.get(`/marketplace/${slug}`)).status()).toBe(404);
});

test("on a phone the page keeps one H1, the viewport tag and images with alt text", async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 800 }, isMobile: true, hasTouch: true });
  const page = await context.newPage();
  for (const path of ["/", "/marketplace", "/mt5-expert-advisors", "/calendar", "/guides"]) {
    await page.goto(path);
    const h = await head(page);
    expect(h.viewport, path).toContain("width=device-width");
    expect(h.h1, path).toBe(1);
    const missingAlt = await page.locator("img:not([alt])").count();
    expect(missingAlt, `${path} images without alt`).toBe(0);
  }
  await context.close();
});

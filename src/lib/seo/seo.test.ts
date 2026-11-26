import { describe, expect, it } from "vitest";
import { fitTitle, HOME_TITLE, pageMetadata, SEO_BRAND, SITE_DESCRIPTION, titleText, trimDescription } from "./site";
import {
  absoluteUrl,
  breadcrumbJsonLd,
  collectionPageJsonLd,
  newsArticleJsonLd,
  organizationJsonLd,
  productJsonLd,
  serializeJsonLd,
  websiteJsonLd,
} from "./jsonld";

const ORIGIN = "https://nurumarkets.com";
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = Record<string, any>;

describe("titles", () => {
  it("adds the search-engine brand to short titles", () => {
    expect(fitTitle("Marketplace")).toBe("Marketplace");
    expect(titleText("Marketplace")).toBe("Marketplace | Nuru Markets");
  });

  it("drops the brand when it would push a title past what a results page shows", () => {
    const long = "How to Install an Expert Advisor (EA) in MetaTrader 4 — Tutorial";
    expect(fitTitle(long)).toEqual({ absolute: long });
    expect(titleText(long)).toBe(long);
  });

  it("names the brand in the homepage title and description (metadata only)", () => {
    expect(HOME_TITLE.startsWith(SEO_BRAND)).toBe(true);
    expect(HOME_TITLE.length).toBeLessThanOrEqual(66);
    expect(SITE_DESCRIPTION).toContain(SEO_BRAND);
    expect(SITE_DESCRIPTION.length).toBeLessThanOrEqual(175);
  });
});

describe("trimDescription", () => {
  it("leaves short text alone and collapses whitespace", () => {
    expect(trimDescription("A  short\n description.")).toBe("A short description.");
  });

  it("cuts long text at a word boundary with an ellipsis, within the budget", () => {
    const text = "Forex trading bots ".repeat(30);
    const out = trimDescription(text);
    expect(out.length).toBeLessThanOrEqual(158);
    expect(out.endsWith("…")).toBe(true);
    expect(out).not.toMatch(/\s…$/);
  });
});

describe("pageMetadata", () => {
  it("builds a self-referencing canonical, Open Graph and Twitter tags with the same title", () => {
    const m = pageMetadata({ title: "Best Forex Brokers", description: "Compare brokers.", path: "/best-brokers" });
    expect(m.alternates?.canonical).toBe("/best-brokers");
    expect((m.openGraph as { siteName: string }).siteName).toBe(SEO_BRAND);
    expect((m.openGraph as { title: string }).title).toBe("Best Forex Brokers | Nuru Markets");
    expect((m.twitter as { card: string }).card).toBe("summary_large_image");
    expect(m.robots).toBeUndefined();
  });

  it("supports noindex, a page image and article dates", () => {
    const m = pageMetadata({ title: "Result", description: "d", path: "/x", noindex: true, type: "article", publishedTime: "2026-01-01T00:00:00.000Z", image: { url: "https://cdn.example/x.png" } });
    expect(m.robots).toEqual({ index: false, follow: true });
    expect((m.openGraph as { type: string; publishedTime: string }).type).toBe("article");
    expect((m.openGraph as { publishedTime: string }).publishedTime).toBe("2026-01-01T00:00:00.000Z");
    expect((m.twitter as { images: string[] }).images).toEqual(["https://cdn.example/x.png"]);
  });
});

describe("structured data", () => {
  it("describes the organisation and site with the brand and its alternate names", () => {
    const org = organizationJsonLd(ORIGIN);
    const site = websiteJsonLd(ORIGIN);
    expect(org["@type"]).toBe("Organization");
    expect(org.name).toBe("Nuru Markets");
    expect(org.alternateName).toEqual(["NuruMarkets", "FX Bot Hub", "Forex Bot Hub", "FXBotHub"]);
    expect(site["@type"]).toBe("WebSite");
    expect(site.url).toBe(ORIGIN);
    expect(site.publisher).toEqual({ "@id": `${ORIGIN}/#organization` });
  });

  it("builds a numbered breadcrumb trail that starts at Home, with the last crumb optionally unlinked", () => {
    const b = breadcrumbJsonLd(ORIGIN, [{ name: "Marketplace", path: "/marketplace" }, { name: "Trend Rider EA" }]) as { itemListElement: Array<Record<string, unknown>> };
    expect(b.itemListElement.map((i) => i.name)).toEqual(["Home", "Marketplace", "Trend Rider EA"]);
    expect(b.itemListElement.map((i) => i.position)).toEqual([1, 2, 3]);
    expect(b.itemListElement[1].item).toBe(`${ORIGIN}/marketplace`);
    expect(b.itemListElement[2].item).toBeUndefined();
  });

  it("describes a product with the price buyers pay, and a rating ONLY when real reviews exist", () => {
    const base = { name: "Trend Rider EA", description: "Trend EA.", path: "/marketplace/trend-rider-ea", images: ["/api/storage/public/a.png"], sellerName: "Acme", price: "65.00", currency: "USD" };
    const unrated = productJsonLd(ORIGIN, { ...base, rating: null }) as Json;
    expect(unrated.aggregateRating).toBeUndefined();
    expect(unrated.offers.price).toBe("65.00");
    expect(unrated.offers.priceCurrency).toBe("USD");
    expect(unrated.image).toEqual([`${ORIGIN}/api/storage/public/a.png`]);
    expect(productJsonLd(ORIGIN, { ...base, rating: { average: 4.5, count: 0 } }).aggregateRating).toBeUndefined();
    const rated = productJsonLd(ORIGIN, { ...base, rating: { average: 4.333333, count: 3 } }) as Json;
    expect(rated.aggregateRating).toMatchObject({ ratingValue: 4.33, reviewCount: 3, bestRating: 5 });
  });

  it("falls back to the site image when a product has none", () => {
    const p = productJsonLd(ORIGIN, { name: "X", description: "d", path: "/marketplace/x", images: [], price: "0.00", currency: "USD" }) as Json;
    expect(p.image).toEqual([`${ORIGIN}/og-image.png`]);
  });

  it("describes a list page by the items it actually lists", () => {
    const c = collectionPageJsonLd(ORIGIN, { name: "MT5 Expert Advisors", description: "d", path: "/mt5-expert-advisors", items: [{ name: "A", path: "/marketplace/a" }, { name: "B", path: "/marketplace/b" }] }) as Json;
    expect(c["@type"]).toBe("CollectionPage");
    expect(c.mainEntity.numberOfItems).toBe(2);
    expect(c.mainEntity.itemListElement[1].url).toBe(`${ORIGIN}/marketplace/b`);
  });

  it("describes a news article as a summary attributed to its source, published by the site", () => {
    const a = newsArticleJsonLd(ORIGIN, { headline: "x".repeat(200), description: "d", path: "/news/a", publishedAt: new Date("2026-05-01T10:00:00Z"), sourceName: "Reuters" }) as Json;
    expect(a["@type"]).toBe("NewsArticle");
    expect(a.headline.length).toBeLessThanOrEqual(110);
    expect(a.datePublished).toBe("2026-05-01T10:00:00.000Z");
    expect(a.dateModified).toBe("2026-05-01T10:00:00.000Z");
    expect(a.author).toEqual({ "@type": "Organization", name: "Reuters" });
    expect(a.publisher.name).toBe("Nuru Markets");
  });

  it("escapes < so seller or member text can never close the script tag", () => {
    const out = serializeJsonLd({ name: "</script><script>alert(1)</script>" });
    expect(out).not.toContain("</script>");
    expect(JSON.parse(out).name).toBe("</script><script>alert(1)</script>");
  });

  it("resolves paths against the origin without doubling slashes", () => {
    expect(absoluteUrl("https://x.com/", "/a")).toBe("https://x.com/a");
    expect(absoluteUrl("https://x.com", "a")).toBe("https://x.com/a");
    expect(absoluteUrl("https://x.com", "https://cdn.example/i.png")).toBe("https://cdn.example/i.png");
  });
});

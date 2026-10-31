import { describe, expect, it } from "vitest";
import { CLEAN_LANDING_PATHS, describeMarketplaceLanding, marketplaceLandingPath, SITEMAP_LANDING_COMBOS } from "./marketplace-landing";
import { titleText } from "./site";

describe("marketplaceLandingPath", () => {
  it("is /marketplace with no defining filters", () => {
    expect(marketplaceLandingPath({})).toBe("/marketplace");
  });

  it("gives the four searched-for views their own clean URL", () => {
    expect(marketplaceLandingPath({ type: "EA", platform: "MT4" })).toBe("/mt4-expert-advisors");
    expect(marketplaceLandingPath({ type: "EA", platform: "MT5" })).toBe("/mt5-expert-advisors");
    expect(marketplaceLandingPath({ type: "EA" })).toBe("/forex-trading-bots");
    expect(marketplaceLandingPath({ type: "INDICATOR" })).toBe("/forex-indicators");
  });

  it("keeps platform and type in a fixed order for the other views", () => {
    expect(marketplaceLandingPath({ type: "INDICATOR", platform: "MT4" })).toBe("/marketplace?platform=MT4&type=INDICATOR");
    expect(marketplaceLandingPath({ type: "SIGNAL" })).toBe("/marketplace?type=SIGNAL");
  });

  it("ignores unknown values and keeps page only past page 1", () => {
    expect(marketplaceLandingPath({ platform: "MULTI_PLATFORM", type: "OTHER", page: 1 })).toBe("/marketplace");
    expect(marketplaceLandingPath({ platform: "MT5", page: 3 })).toBe("/marketplace?platform=MT5&page=3");
    expect(marketplaceLandingPath({ platform: "MT5", type: "EA", page: 2 })).toBe("/mt5-expert-advisors?page=2");
  });

  it("encodes category slugs, and a category view never uses a clean URL", () => {
    expect(marketplaceLandingPath({ categorySlug: "scalping eas" })).toBe("/marketplace?categorySlug=scalping+eas");
    expect(marketplaceLandingPath({ type: "EA", categorySlug: "scalping" })).toBe("/marketplace?type=EA&categorySlug=scalping");
  });

  it("every clean path is a real top-level route name", () => {
    for (const path of Object.values(CLEAN_LANDING_PATHS)) expect(path).toMatch(/^\/[a-z0-9-]+$/);
  });
});

describe("describeMarketplaceLanding", () => {
  it("names the MT4 EA view, with search-friendly words in the title and the visible heading unchanged", () => {
    const landing = describeMarketplaceLanding({ platform: "MT4", type: "EA" });
    expect(landing.heading).toBe("MT4 Expert Advisors");
    expect(landing.title).toContain("MT4 Expert Advisors");
    expect(landing.title).toContain("Forex Trading Bots");
    expect(landing.canonicalPath).toBe("/mt4-expert-advisors");
    expect(landing.noindex).toBe(false);
  });

  it("keeps the plain Marketplace heading for unfiltered and sort-only views", () => {
    expect(describeMarketplaceLanding({}).heading).toBe("Marketplace");
    expect(describeMarketplaceLanding({}).title).toContain("Forex Trading Bots");
  });

  it("noindexes free-text search results but canonicalises them to the base view", () => {
    const landing = describeMarketplaceLanding({ q: "grid" });
    expect(landing.noindex).toBe(true);
    expect(landing.canonicalPath).toBe("/marketplace");
  });

  it("uses the category name when known", () => {
    const landing = describeMarketplaceLanding({ categorySlug: "scalping", categoryName: "Scalping" });
    expect(landing.heading).toBe("Scalping");
    expect(landing.canonicalPath).toBe("/marketplace?categorySlug=scalping");
  });

  it("gives later pages distinct titles and canonicals", () => {
    const landing = describeMarketplaceLanding({ type: "INDICATOR", page: 2 });
    expect(landing.title).toBe("Forex Indicators for MetaTrader 4 & 5 (MT4 / MT5) — Page 2");
    expect(landing.canonicalPath).toBe("/forex-indicators?page=2");
  });

  it("names the search-engine brand in descriptions, never the short interface name", () => {
    for (const combo of SITEMAP_LANDING_COMBOS) {
      const { description } = describeMarketplaceLanding(combo);
      expect(description).toContain("Forex Bot Hub");
      expect(description).not.toContain("FX Bot Hub");
    }
  });

  it("every landing has a unique title and a description that fits a results page", () => {
    const seen = new Set<string>();
    for (const combo of SITEMAP_LANDING_COMBOS) {
      const { title, description } = describeMarketplaceLanding(combo);
      expect(seen.has(title), title).toBe(false);
      seen.add(title);
      expect(description.length, description).toBeLessThanOrEqual(190);
      expect(titleText(title).length, title).toBeLessThanOrEqual(75);
    }
  });
});

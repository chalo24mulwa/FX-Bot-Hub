import { SEO_BRAND } from "./site";

/**
 * Search-friendly landing views of /marketplace (e.g. "MT4 Expert Advisors").
 *
 * The header's Marketplace menu links to filtered views such as
 * `/marketplace?platform=MT4&type=EA`. Each meaningful filter combination gets its own
 * title, description, heading and a canonical URL that keeps only the parameters that
 * define the page (platform, type, category, page). Sort order, free-text search and
 * other display filters are dropped from the canonical so they don't compete with it as
 * duplicate pages; free-text search results are additionally noindex.
 *
 * The four views people actually search for also have a clean URL of their own
 * (CLEAN_LANDING_PATHS: /mt5-expert-advisors, /mt4-expert-advisors, /forex-trading-bots,
 * /forex-indicators). The query-string address keeps working and canonicalises to it, so
 * the two never compete.
 *
 * Pure (no I/O) so it's unit-tested in marketplace-landing.test.ts. The sitemap uses the
 * same `marketplaceLandingPath()` so its URLs always equal the pages' own canonicals.
 */

export type LandingPlatform = "MT4" | "MT5";
export type LandingType = "EA" | "INDICATOR" | "SIGNAL" | "TOOL";

export interface MarketplaceLandingInput {
  platform?: string;
  type?: string;
  categorySlug?: string;
  categoryName?: string;
  q?: string;
  page?: number;
}

export interface MarketplaceLanding {
  /** The visible <h1> (unchanged from what the page always showed). */
  heading: string;
  /** The <title> text, written for search results (the brand suffix is added by pageMetadata). */
  title: string;
  description: string;
  canonicalPath: string;
  noindex: boolean;
}

const PLATFORMS: readonly LandingPlatform[] = ["MT4", "MT5"];
const TYPES: readonly LandingType[] = ["EA", "INDICATOR", "SIGNAL", "TOOL"];

const PLATFORM_LONG: Record<LandingPlatform, string> = { MT4: "MetaTrader 4", MT5: "MetaTrader 5" };

const TYPE_HEADING: Record<LandingType, string> = {
  EA: "Expert Advisors",
  INDICATOR: "Indicators",
  SIGNAL: "Signal Tools",
  TOOL: "Trading Tools",
};

/** Views with a clean URL of their own, keyed by `platform|type`. */
export const CLEAN_LANDING_PATHS: Readonly<Record<string, string>> = {
  "MT5|EA": "/mt5-expert-advisors",
  "MT4|EA": "/mt4-expert-advisors",
  "|EA": "/forex-trading-bots",
  "|INDICATOR": "/forex-indicators",
};

function asPlatform(value?: string): LandingPlatform | undefined {
  return PLATFORMS.find((p) => p === value);
}

function asType(value?: string): LandingType | undefined {
  return TYPES.find((t) => t === value);
}

/** Canonical path for a landing view; parameters always appear in this fixed order. */
export function marketplaceLandingPath(input: { platform?: string; type?: string; categorySlug?: string; page?: number }): string {
  const params = new URLSearchParams();
  const platform = asPlatform(input.platform);
  const type = asType(input.type);
  const clean = !input.categorySlug && type ? CLEAN_LANDING_PATHS[`${platform ?? ""}|${type}`] : undefined;
  if (!clean) {
    if (platform) params.set("platform", platform);
    if (type) params.set("type", type);
    if (input.categorySlug) params.set("categorySlug", input.categorySlug);
  }
  if (input.page && input.page > 1) params.set("page", String(input.page));
  const query = params.toString();
  const base = clean ?? "/marketplace";
  return query ? `${base}?${query}` : base;
}

export function describeMarketplaceLanding(input: MarketplaceLandingInput): MarketplaceLanding {
  const platform = asPlatform(input.platform);
  const type = asType(input.type);
  const canonicalPath = marketplaceLandingPath(input);
  const noindex = Boolean(input.q && input.q.trim());

  let heading = "Marketplace";
  let title = "Forex Trading Bots & Indicators Marketplace (MT4 & MT5)";
  let description = `Browse forex trading bots on ${SEO_BRAND}: MT4 and MT5 Expert Advisors, forex indicators and signal tools with documentation, reviews and license management.`;

  if (type) {
    const what = TYPE_HEADING[type];
    heading = platform ? `${platform} ${what}` : what;
    if (type === "EA") {
      title = platform ? `${platform} Expert Advisors (EAs) — Forex Trading Bots for ${PLATFORM_LONG[platform]}` : "Forex Trading Bots: MT4 & MT5 Expert Advisors (EAs)";
      description = platform
        ? `Browse ${platform} Expert Advisors (EAs): automated forex trading bots for ${PLATFORM_LONG[platform]}, with product details, reviews and license management on ${SEO_BRAND}.`
        : `Browse forex trading bots: MT4 and MT5 Expert Advisors (EAs) for automated trading, with product details, reviews and license management on ${SEO_BRAND}.`;
    } else if (type === "INDICATOR") {
      title = platform ? `${platform} Forex Indicators — Custom Indicators for ${PLATFORM_LONG[platform]}` : "Forex Indicators for MetaTrader 4 & 5 (MT4 / MT5)";
      description = platform
        ? `Browse custom ${platform} forex indicators for ${PLATFORM_LONG[platform]}, with product details, reviews and license management on ${SEO_BRAND}.`
        : `Browse forex indicators for MetaTrader 4 and MetaTrader 5: custom MT4 and MT5 technical indicators with product details and reviews on ${SEO_BRAND}.`;
    } else if (type === "SIGNAL") {
      title = platform ? `${platform} Forex Signal Tools for ${PLATFORM_LONG[platform]}` : "Forex Trading Signal Tools for MT4 & MT5";
      description = `Browse forex trading signal tools${platform ? ` for ${PLATFORM_LONG[platform]}` : " for MetaTrader 4 and MetaTrader 5"} listed on ${SEO_BRAND}, with product details, reviews and license management.`;
    } else {
      title = platform ? `${platform} Forex Trading Tools and Utilities` : "Forex Trading Tools and Utilities for MT4 & MT5";
      description = `Browse forex trading tools and utilities${platform ? ` for ${PLATFORM_LONG[platform]}` : " for MetaTrader 4 and MetaTrader 5"} listed on ${SEO_BRAND}, with product details and reviews.`;
    }
  } else if (platform) {
    heading = `${platform} Products`;
    title = `${platform} Expert Advisors and Indicators — ${PLATFORM_LONG[platform]} Forex Tools`;
    description = `Browse ${PLATFORM_LONG[platform]} (${platform}) Expert Advisors, forex indicators and trading tools listed on ${SEO_BRAND}.`;
  }

  if (input.categoryName) {
    heading = input.categoryName;
    title = `${input.categoryName} — Forex Trading Bots & Indicators`;
    description = `Browse ${input.categoryName} products for MetaTrader 4 and MetaTrader 5 on ${SEO_BRAND}: forex trading bots, indicators and tools.`;
  }

  if (input.page && input.page > 1) {
    title = `${title} — Page ${input.page}`;
  }

  return { heading, title, description, canonicalPath, noindex };
}

/** The platform × type landing views worth listing in the sitemap (when they have products). */
export const SITEMAP_LANDING_COMBOS: ReadonlyArray<{ platform?: LandingPlatform; type: LandingType }> = [
  { platform: "MT4", type: "EA" },
  { platform: "MT5", type: "EA" },
  { platform: "MT4", type: "INDICATOR" },
  { platform: "MT5", type: "INDICATOR" },
  { type: "EA" },
  { type: "INDICATOR" },
  { type: "SIGNAL" },
  { type: "TOOL" },
];

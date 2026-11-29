import { GUIDES } from "@/content/guides";
import { TUTORIALS } from "@/content/tutorials";
import { searchGuides } from "@/lib/guides/search";
import { searchTutorials } from "@/lib/tutorials/search";
import { normalizeQuery, scoreFields, searchTerms } from "./terms";
import type { SearchResult } from "./types";

/**
 * Search over content that lives in the code, not the database: the site's own sections, guides and tutorials.
 * Pure (no database, no network) — unit-tested in search.test.ts.
 */

interface SitePage {
  title: string;
  url: string;
  description: string;
  /** Other words people use for this section. */
  keywords: string;
}

/** The public sections of the site, so a search for "calendar", "partner" or "vps" finds the section itself. */
export const SITE_PAGES: SitePage[] = [
  { title: "Marketplace", url: "/marketplace", description: "Expert Advisors, indicators, signal tools and trading utilities for MT4 and MT5.", keywords: "shop store buy products robots bots ea eas" },
  { title: "MT5 Expert Advisors", url: "/mt5-expert-advisors", description: "Automated trading robots for MetaTrader 5.", keywords: "mt5 metatrader 5 ea eas robots bots" },
  { title: "MT4 Expert Advisors", url: "/mt4-expert-advisors", description: "Automated trading robots for MetaTrader 4.", keywords: "mt4 metatrader 4 ea eas robots bots" },
  { title: "Forex Trading Bots", url: "/forex-trading-bots", description: "Expert Advisors that trade for you on MT4 and MT5.", keywords: "robots automated algo algorithmic ea" },
  { title: "Forex Indicators", url: "/forex-indicators", description: "Custom indicators for MT4 and MT5 charts.", keywords: "indicator mt4 mt5 chart tools" },
  { title: "Free Products", url: "/marketplace?pricingType=FREE", description: "Free Expert Advisors, indicators and tools.", keywords: "free download" },
  { title: "News Calendar", url: "/calendar", description: "Economic events and releases with impact, actual, forecast and previous values.", keywords: "economic calendar events releases nfp cpi interest rate central bank forex factory" },
  { title: "News Articles", url: "/news", description: "Forex market headlines and currency news.", keywords: "news headlines breaking market" },
  { title: "Forex Signals", url: "/signals", description: "Trade signals published by independent providers.", keywords: "signals trade ideas providers buy sell" },
  { title: "Insights Dashboard", url: "/intelligence", description: "Calendar, news and signals in one view.", keywords: "dashboard market overview intelligence" },
  { title: "Community", url: "/community", description: "Discussions, questions and trading ideas from members.", keywords: "forum discussion ideas members chat" },
  { title: "Best Brokers", url: "/best-brokers", description: "Forex brokers compared: regulation, platforms, deposits and spreads.", keywords: "broker brokers regulated compare spreads deposit" },
  { title: "Forex VPS", url: "/vps", description: "VPS hosting for running MT4 and MT5 Expert Advisors around the clock.", keywords: "vps hosting server latency 24/7" },
  { title: "Guides", url: "/guides", description: "Forex and automated-trading guides.", keywords: "learn learning beginner education articles" },
  { title: "Tutorials", url: "/tutorials", description: "Step-by-step how-tos for MetaTrader and Nuru Markets.", keywords: "how to howto install setup step by step" },
  { title: "Developer Resources", url: "/developer-resources", description: "Selling on Nuru Markets: listing, files and the license API.", keywords: "developers sellers sell api license publish" },
  { title: "Partnership Programme", url: "/partnership", description: "Earn commission by referring traders to Nuru Markets.", keywords: "partner partners affiliate referral commission earn" },
  { title: "Sell on Nuru Markets", url: "/dashboard/become-seller", description: "Open a seller account and list your EAs and indicators.", keywords: "seller sell vendor become seller list" },
  { title: "Sign up", url: "/auth/sign-up", description: "Create a free Nuru Markets account.", keywords: "register account join create" },
  { title: "Sign in", url: "/auth/sign-in", description: "Sign in to your Nuru Markets account.", keywords: "login log in account" },
];

export function searchSitePages(query: string, limit: number): SearchResult[] {
  const terms = searchTerms(query);
  return SITE_PAGES.map((page, order) => ({
    page,
    order,
    score: scoreFields(
      [
        { text: page.title, weight: 5 },
        { text: page.keywords, weight: 3 },
        { text: page.description, weight: 2 },
      ],
      terms,
    ),
  }))
    .filter((r) => r.score > 0)
    .sort((a, b) => b.score - a.score || a.order - b.order)
    .slice(0, limit)
    .map(({ page }) => ({ id: page.url, type: "page" as const, title: page.title, subtitle: page.description, url: page.url }));
}

export function searchGuideContent(query: string, limit: number): SearchResult[] {
  const q = normalizeQuery(query);
  if (!q) return [];
  return searchGuides(GUIDES, q.toLowerCase(), "")
    .slice(0, limit)
    .map((g) => ({ id: g.slug, type: "guide" as const, title: g.title, subtitle: g.description, url: `/guides/${g.slug}` }));
}

export function searchTutorialContent(query: string, limit: number): SearchResult[] {
  const q = normalizeQuery(query);
  if (!q) return [];
  return searchTutorials(TUTORIALS, { q: q.toLowerCase(), category: "", difficulty: "", sort: "relevance" })
    .slice(0, limit)
    .map((t) => ({ id: t.slug, type: "tutorial" as const, title: t.title, subtitle: t.description, url: `/tutorials/${t.slug}` }));
}

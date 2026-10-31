import type { Metadata } from "next";

/**
 * Brand + shared SEO defaults. Pure (no `@/lib/env` import) so it can be used
 * from metadata exports and unit tests alike.
 *
 * Two names on purpose: `SITE_NAME` is what the interface shows ("FX Bot Hub" — the logo and
 * on-page copy); `SEO_BRAND` is the name search engines are told about ("Forex Bot Hub" — page
 * title suffixes, Open Graph, structured data). Nothing on a page's visible body uses SEO_BRAND.
 */
export const SITE_NAME = "FX Bot Hub";
export const SEO_BRAND = "Forex Bot Hub";
/** Other spellings people search for / link with; declared as alternate names in structured data. */
export const SEO_ALTERNATE_NAMES = ["FX Bot Hub", "FXBotHub"] as const;
export const SITE_TAGLINE = "Forex Trading Tools and Insights";
export const SITE_DESCRIPTION =
  "Forex Bot Hub: forex trading bots, MT5 and MT4 Expert Advisors and indicators, with a live economic calendar, forex news, trading signals and a community.";
/** The homepage <title> (metadata only; the page's visible heading is unchanged). */
export const HOME_TITLE = `${SEO_BRAND} — Forex Trading Bots, MT5 & MT4 Expert Advisors`;

/** 1200x630 share image in /public, used wherever a page has no image of its own. */
export const DEFAULT_OG_IMAGE = {
  url: "/og-image.png",
  width: 1200,
  height: 630,
  alt: `${SEO_BRAND} — ${SITE_TAGLINE}`,
};

/** Search results show about 60 characters of a title and about 155 of a description. */
export const TITLE_SUFFIX = ` | ${SEO_BRAND}`;
const TITLE_BUDGET = 66;
const DESCRIPTION_BUDGET = 158;

/**
 * The <title> for a page: `Title | Forex Bot Hub`, except that when adding the brand would push a
 * title past what a results page shows, the brand is dropped (the page's own words matter more).
 */
export function fitTitle(title: string): NonNullable<Metadata["title"]> {
  return title.length + TITLE_SUFFIX.length > TITLE_BUDGET ? { absolute: title } : title;
}

/** The text of {@link fitTitle}, as it will actually be shown (Open Graph/Twitter titles must match it). */
export function titleText(title: string): string {
  return title.length + TITLE_SUFFIX.length > TITLE_BUDGET ? title : `${title}${TITLE_SUFFIX}`;
}

/** Collapses whitespace and trims to a meta-description length at a word boundary, with an ellipsis when cut. */
export function trimDescription(text: string, max = DESCRIPTION_BUDGET): string {
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length <= max) return clean;
  const cut = clean.slice(0, max - 1);
  const lastSpace = cut.lastIndexOf(" ");
  return `${(lastSpace > max * 0.6 ? cut.slice(0, lastSpace) : cut).replace(/[\s,;:.\-–—]+$/, "")}…`;
}

interface PageSeoInput {
  /** Page title; a brand suffix is appended unless that would make it too long to show. */
  title: string;
  description: string;
  /** Path of this page's canonical URL, e.g. "/calendar" (resolved against metadataBase). */
  path: string;
  /** Mark thin or private pages noindex while still letting crawlers follow their links. */
  noindex?: boolean;
  /** Page-specific share image (absolute URL or a path in /public); defaults to the site image. */
  image?: { url: string; width?: number; height?: number; alt?: string };
  /** Open Graph type; "article" also takes the dates below. */
  type?: "website" | "article";
  publishedTime?: string;
  modifiedTime?: string;
}

/**
 * Metadata for a public page: title, description, a self-referencing canonical, and
 * Open Graph/Twitter tags. Next merges metadata shallowly, so a page that sets
 * `openGraph` replaces the root one entirely — this rebuilds it with the site name
 * and default image instead of silently dropping them.
 */
export function pageMetadata({ title, description, path, noindex, image, type = "website", publishedTime, modifiedTime }: PageSeoInput): Metadata {
  const shown = titleText(title);
  const og = image ?? DEFAULT_OG_IMAGE;
  return {
    title: fitTitle(title),
    description,
    alternates: { canonical: path },
    openGraph: {
      type,
      siteName: SEO_BRAND,
      title: shown,
      description,
      url: path,
      images: [og],
      ...(type === "article" ? { publishedTime, modifiedTime } : {}),
    },
    twitter: {
      card: "summary_large_image",
      title: shown,
      description,
      images: [og.url],
    },
    ...(noindex ? { robots: { index: false, follow: true } } : {}),
  };
}

/** Metadata for pages that must never appear in search results (auth, cart, invoices). */
export const PRIVATE_PAGE_ROBOTS: Metadata["robots"] = { index: false, follow: false };

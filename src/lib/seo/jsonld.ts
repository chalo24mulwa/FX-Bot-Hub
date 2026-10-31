import { DEFAULT_OG_IMAGE, SEO_ALTERNATE_NAMES, SEO_BRAND, SITE_DESCRIPTION } from "./site";

// Pure builders for schema.org JSON-LD. They describe only what the page itself shows — no ratings without reviews, no prices that
// are not on the page — and take the site's origin as a parameter so they stay free of server env (unit-tested in jsonld.test.ts).

export type JsonLdNode = Record<string, unknown>;

export function absoluteUrl(origin: string, pathOrUrl: string): string {
  if (/^https?:\/\//i.test(pathOrUrl)) return pathOrUrl;
  return `${origin.replace(/\/$/, "")}${pathOrUrl.startsWith("/") ? "" : "/"}${pathOrUrl}`;
}

export function organizationJsonLd(origin: string): JsonLdNode {
  return {
    "@context": "https://schema.org",
    "@type": "Organization",
    "@id": `${origin}/#organization`,
    name: SEO_BRAND,
    alternateName: [...SEO_ALTERNATE_NAMES],
    url: origin,
    logo: { "@type": "ImageObject", url: absoluteUrl(origin, "/logo.png") },
    description: SITE_DESCRIPTION,
  };
}

export function websiteJsonLd(origin: string): JsonLdNode {
  return {
    "@context": "https://schema.org",
    "@type": "WebSite",
    "@id": `${origin}/#website`,
    name: SEO_BRAND,
    alternateName: [...SEO_ALTERNATE_NAMES],
    url: origin,
    description: SITE_DESCRIPTION,
    inLanguage: "en",
    publisher: { "@id": `${origin}/#organization` },
  };
}

export interface Crumb {
  name: string;
  /** Path (or absolute URL) of the crumb; the last crumb may omit it (it is the current page). */
  path?: string;
}

/** BreadcrumbList for a page. Always starts at Home. */
export function breadcrumbJsonLd(origin: string, crumbs: Crumb[]): JsonLdNode {
  const all: Crumb[] = [{ name: "Home", path: "/" }, ...crumbs];
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: all.map((crumb, index) => ({
      "@type": "ListItem",
      position: index + 1,
      name: crumb.name,
      ...(crumb.path ? { item: absoluteUrl(origin, crumb.path) } : {}),
    })),
  };
}

/** A list page (marketplace views, news): a CollectionPage whose main entity is the items actually listed. */
export function collectionPageJsonLd(
  origin: string,
  input: { name: string; description: string; path: string; items: Array<{ name: string; path: string }> },
): JsonLdNode {
  return {
    "@context": "https://schema.org",
    "@type": "CollectionPage",
    name: input.name,
    description: input.description,
    url: absoluteUrl(origin, input.path),
    isPartOf: { "@id": `${origin}/#website` },
    mainEntity: {
      "@type": "ItemList",
      numberOfItems: input.items.length,
      itemListElement: input.items.map((item, index) => ({
        "@type": "ListItem",
        position: index + 1,
        url: absoluteUrl(origin, item.path),
        name: item.name,
      })),
    },
  };
}

export interface ProductJsonLdInput {
  name: string;
  description: string;
  path: string;
  images: string[];
  sellerName?: string | null;
  /** The price buyers pay (the offer price), in major units, e.g. "65.00". */
  price: string;
  currency: string;
  category?: string | null;
  /** Only when at least one real review exists. */
  rating?: { average: number; count: number } | null;
}

export function productJsonLd(origin: string, input: ProductJsonLdInput): JsonLdNode {
  const url = absoluteUrl(origin, input.path);
  const rated = input.rating && input.rating.count > 0 && Number.isFinite(input.rating.average);
  return {
    "@context": "https://schema.org",
    "@type": "Product",
    "@id": `${url}#product`,
    name: input.name,
    description: input.description,
    url,
    image: input.images.length ? input.images.map((i) => absoluteUrl(origin, i)) : [absoluteUrl(origin, DEFAULT_OG_IMAGE.url)],
    ...(input.category ? { category: input.category } : {}),
    brand: { "@type": "Brand", name: input.sellerName || SEO_BRAND },
    ...(rated
      ? { aggregateRating: { "@type": "AggregateRating", ratingValue: Number(input.rating!.average.toFixed(2)), reviewCount: input.rating!.count, bestRating: 5, worstRating: 1 } }
      : {}),
    offers: {
      "@type": "Offer",
      url,
      price: input.price,
      priceCurrency: input.currency,
      availability: "https://schema.org/InStock",
      seller: { "@type": "Organization", name: input.sellerName || SEO_BRAND },
    },
  };
}

export interface NewsArticleJsonLdInput {
  headline: string;
  description: string;
  path: string;
  image?: string | null;
  publishedAt?: Date | null;
  modifiedAt?: Date | null;
  sourceName?: string | null;
}

/** News on this site is a summary with attribution to the source, so the author is the source and this site is the publisher. */
export function newsArticleJsonLd(origin: string, input: NewsArticleJsonLdInput): JsonLdNode {
  const url = absoluteUrl(origin, input.path);
  return {
    "@context": "https://schema.org",
    "@type": "NewsArticle",
    "@id": `${url}#article`,
    headline: input.headline.slice(0, 110),
    description: input.description,
    mainEntityOfPage: url,
    image: [absoluteUrl(origin, input.image || DEFAULT_OG_IMAGE.url)],
    ...(input.publishedAt ? { datePublished: input.publishedAt.toISOString() } : {}),
    dateModified: (input.modifiedAt ?? input.publishedAt ?? new Date()).toISOString(),
    ...(input.sourceName ? { author: { "@type": "Organization", name: input.sourceName } } : {}),
    publisher: { "@type": "Organization", name: SEO_BRAND, logo: { "@type": "ImageObject", url: absoluteUrl(origin, "/logo.png") } },
  };
}

/** Serialises JSON-LD for a <script> tag; "<" is escaped so the data can never close the tag early. */
export function serializeJsonLd(data: JsonLdNode | JsonLdNode[]): string {
  return JSON.stringify(data).replace(/</g, "\\u003c");
}

import type { MetadataRoute } from "next";
import { db } from "@/lib/db";
import { cacheWrap } from "@/lib/cache";
import { listDistinctCurrencies } from "@/services/calendar/calendar-service";
import { resolveSiteUrl } from "@/lib/site-url";
import { marketplaceLandingPath, SITEMAP_LANDING_COMBOS } from "@/lib/seo/marketplace-landing";
import { GUIDES } from "@/content/guides";
import { getPublicUrl } from "@/lib/storage/public-url";
import { TUTORIALS } from "@/content/tutorials";

// Built per request from the database, not once at build time — otherwise new products,
// articles and posts wouldn't appear in the sitemap until the next deploy. The database part is
// cached for half an hour (memory + the shared disk cache): crawlers fetch the sitemap often, and
// each fetch used to run ten queries and wake the database. New pages still appear within 30 min.
export const dynamic = "force-dynamic";
const SITEMAP_DATA_TTL_SECONDS = 1800;

// Same defensive base URL as the root layout's metadataBase (see robots.ts).
const siteUrl = resolveSiteUrl().replace(/\/$/, "");

// Every URL listed here must be a public, indexable page whose own canonical is this
// exact URL. Private areas (/admin, /seller, /dashboard, /cart, /invoices, /auth),
// noindexed "coming soon" stubs (/analysis) and search results are left out.
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const [
    products,
    categories,
    landingCounts,
    currencies,
    articles,
    providers,
    communityCategories,
    communityPosts,
    brokers,
    vpsProviders,
  ] = await cacheWrap("sitemap:data", SITEMAP_DATA_TTL_SECONDS, () => Promise.all([
    db.product.findMany({
      where: { status: "PUBLISHED" },
      select: { slug: true, updatedAt: true, images: { orderBy: { position: "asc" }, take: 1, select: { storageKey: true } } },
      take: 5000,
    }),
    // Only categories that actually list something — an empty category page is thin content.
    db.productCategory.findMany({
      where: { products: { some: { status: "PUBLISHED" } } },
      select: { slug: true },
    }),
    db.product.groupBy({
      by: ["platform", "type"],
      where: { status: "PUBLISHED" },
      _count: { _all: true },
    }),
    listDistinctCurrencies(),
    db.newsArticle.findMany({
      where: { status: "PUBLISHED" },
      select: { slug: true, updatedAt: true },
      take: 5000,
    }),
    db.signalProviderProfile.findMany({ select: { slug: true, updatedAt: true } }),
    db.communityCategory.findMany({ where: { isActive: true }, select: { slug: true } }),
    db.communityPost.findMany({
      where: { status: "PUBLISHED" },
      select: { id: true, updatedAt: true },
      orderBy: { createdAt: "desc" },
      take: 2000,
    }),
    // Only published brokers. A failure here (for example before the Best Brokers migration has run)
    // must never take the whole sitemap down, so it degrades to "no broker pages".
    db.broker.findMany({ where: { status: "PUBLISHED" }, select: { slug: true, updatedAt: true }, take: 500 }).catch(() => []),
    // Same defensive posture for VPS providers (the table may not exist yet while a deploy is in flight).
    db.vpsProvider.findMany({ where: { status: "PUBLISHED" }, select: { slug: true, updatedAt: true }, take: 500 }).catch(() => []),
  ]));

  const url = (path: string) => `${siteUrl}${path === "/" ? "" : path}`;
  const absolute = (pathOrUrl: string) => (/^https?:\/\//i.test(pathOrUrl) ? pathOrUrl : `${siteUrl}${pathOrUrl}`);

  // MT4/MT5 EA and indicator landing views (the header's Marketplace links), listed
  // only once they have at least one published product.
  const hasProducts = (platform: string | undefined, type: string) =>
    landingCounts.some((row) => row.type === type && (!platform || row.platform === platform) && row._count._all > 0);
  const landingPages = SITEMAP_LANDING_COMBOS.filter((combo) => hasProducts(combo.platform, combo.type)).map((combo) => ({
    url: url(marketplaceLandingPath(combo)),
    changeFrequency: "daily" as const,
    priority: 0.7,
  }));

  return [
    { url: url("/"), changeFrequency: "daily", priority: 1 },
    { url: url("/marketplace"), changeFrequency: "daily", priority: 0.9 },
    { url: url("/calendar"), changeFrequency: "hourly", priority: 0.8 },
    { url: url("/news"), changeFrequency: "hourly", priority: 0.7 },
    { url: url("/intelligence"), changeFrequency: "hourly", priority: 0.6 },
    { url: url("/signals"), changeFrequency: "hourly", priority: 0.6 },
    { url: url("/community"), changeFrequency: "hourly", priority: 0.6 },
    { url: url("/developer-resources"), changeFrequency: "monthly", priority: 0.6 },
    { url: url("/download"), changeFrequency: "monthly", priority: 0.5 },
    { url: url("/privacy"), changeFrequency: "yearly", priority: 0.3 },
    { url: url("/terms"), changeFrequency: "yearly", priority: 0.3 },
    { url: url("/account-deletion"), changeFrequency: "yearly", priority: 0.3 },
    { url: url("/guides"), changeFrequency: "weekly", priority: 0.7 },
    ...GUIDES.map((g) => ({
      url: url(`/guides/${g.slug}`),
      lastModified: new Date(`${g.updated}T00:00:00Z`),
      changeFrequency: "monthly" as const,
      priority: 0.6,
    })),
    { url: url("/tutorials"), changeFrequency: "weekly", priority: 0.7 },
    { url: url("/best-brokers"), changeFrequency: "weekly", priority: 0.7 },
    ...brokers.map((b) => ({
      url: url(`/best-brokers/${b.slug}`),
      lastModified: b.updatedAt,
      changeFrequency: "weekly" as const,
      priority: 0.5,
    })),
    { url: url("/vps"), changeFrequency: "weekly", priority: 0.7 },
    ...vpsProviders.map((p) => ({
      url: url(`/vps/${p.slug}`),
      lastModified: p.updatedAt,
      changeFrequency: "weekly" as const,
      priority: 0.5,
    })),
    { url: url("/partnership"), changeFrequency: "monthly", priority: 0.5 },
    { url: url("/partnership/terms"), changeFrequency: "monthly", priority: 0.3 },
    ...TUTORIALS.map((t) => ({
      url: url(`/tutorials/${t.slug}`),
      lastModified: new Date(`${t.updated}T00:00:00Z`),
      changeFrequency: "monthly" as const,
      priority: 0.6,
    })),
    ...landingPages,
    ...categories.map((c) => ({
      url: url(marketplaceLandingPath({ categorySlug: c.slug })),
      changeFrequency: "daily" as const,
      priority: 0.6,
    })),
    ...products.map((p) => ({
      url: url(`/marketplace/${p.slug}`),
      lastModified: p.updatedAt,
      changeFrequency: "weekly" as const,
      priority: 0.8,
      // Image sitemap entry: the cover photo, so the listing can appear in image search (its address is absolute and crawlable —
      // robots.txt allows /api/storage/public/).
      ...(p.images[0] ? { images: [absolute(getPublicUrl(p.images[0].storageKey))] } : {}),
    })),
    ...currencies.filter((code) => /^[A-Z]{3}$/.test(code)).map((code) => ({
      url: url(`/calendar/${code.toLowerCase()}`),
      changeFrequency: "hourly" as const,
      priority: 0.5,
    })),
    ...articles.map((a) => ({
      url: url(`/news/${a.slug}`),
      lastModified: a.updatedAt,
      changeFrequency: "daily" as const,
      priority: 0.6,
    })),
    ...providers.map((p) => ({
      url: url(`/signals/provider/${p.slug}`),
      lastModified: p.updatedAt,
      changeFrequency: "weekly" as const,
      priority: 0.5,
    })),
    ...communityCategories.map((c) => ({
      url: url(`/community/c/${c.slug}`),
      changeFrequency: "daily" as const,
      priority: 0.5,
    })),
    ...communityPosts.map((p) => ({
      url: url(`/community/post/${p.id}`),
      lastModified: p.updatedAt,
      changeFrequency: "weekly" as const,
      priority: 0.4,
    })),
  ];
}

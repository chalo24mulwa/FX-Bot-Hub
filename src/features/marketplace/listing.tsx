import { cacheWrap } from "@/lib/cache";
import type { Metadata } from "next";
import { listProductsQuerySchema } from "@/lib/validations/product";
import { listPublishedProducts } from "@/server/services/product-service";
import { ProductCard } from "@/components/marketplace/product-card";
import { MarketplaceFilters } from "@/components/marketplace/marketplace-filters";
import { SiteSearch } from "@/components/search/site-search";
import { PartnershipInlineLink } from "@/components/partnership/partnership-cta";
import { Pagination } from "@/components/marketplace/pagination";
import { JsonLd } from "@/components/seo/json-ld";
import { auth } from "@/lib/auth";
import { listFavoriteProductIds } from "@/features/favorites/favorite-service";
import { track } from "@/lib/analytics/track";
import { db } from "@/lib/db";
import { describeMarketplaceLanding } from "@/lib/seo/marketplace-landing";
import { breadcrumbJsonLd, collectionPageJsonLd } from "@/lib/seo/jsonld";
import { pageMetadata } from "@/lib/seo/site";
import { resolveSiteUrl } from "@/lib/site-url";

export type SearchParams = Record<string, string | string[] | undefined>;

/** A fixed platform/type for the clean landing routes (/mt5-expert-advisors …); they always win over a stray query value. */
export interface ListingPreset {
  platform?: "MT4" | "MT5";
  type?: "EA" | "INDICATOR" | "SIGNAL" | "TOOL";
  /** The route the preset lives at; pagination links stay on it. */
  basePath: string;
}

function withPreset(params: SearchParams, preset?: ListingPreset): SearchParams {
  if (!preset) return params;
  return { ...params, ...(preset.platform ? { platform: preset.platform } : {}), ...(preset.type ? { type: preset.type } : {}) };
}

async function resolveLanding(params: SearchParams) {
  const query = listProductsQuerySchema.parse(params);
  const category = query.categorySlug
    ? await cacheWrap(`marketplace:category:${query.categorySlug}`, 3600, () =>
        db.productCategory.findUnique({ where: { slug: query.categorySlug as string }, select: { name: true } })
      )
    : null;
  const landing = describeMarketplaceLanding({
    platform: query.platform,
    type: query.type,
    categorySlug: category ? query.categorySlug : undefined,
    categoryName: category?.name,
    q: query.q,
    page: query.page,
  });
  return { query, landing };
}

export async function marketplaceListingMetadata(searchParams: Promise<SearchParams>, preset?: ListingPreset): Promise<Metadata> {
  const { landing } = await resolveLanding(withPreset(await searchParams, preset));
  return pageMetadata({
    title: landing.title,
    description: landing.description,
    path: landing.canonicalPath,
    noindex: landing.noindex,
  });
}

export async function MarketplaceListing({ searchParams, preset }: { searchParams: Promise<SearchParams>; preset?: ListingPreset }) {
  const rawParams = await searchParams;
  const params = withPreset(rawParams, preset);
  // The session is a JWT decode (no database), so resolving it first lets everything that needs the database run side by side:
  // each database round trip is ~100 ms, and they used to queue one behind another.
  const session = await auth();
  const parsed = listProductsQuerySchema.parse(params);
  const [{ query, landing }, { items, total, page, pageSize }, favoriteIds] = await Promise.all([
    resolveLanding(params),
    listPublishedProducts(parsed),
    session?.user ? listFavoriteProductIds(session.user.id) : Promise.resolve(new Set<string>()),
  ]);

  if (query.q) {
    void track({ type: "SEARCH", userId: session?.user.id, metadata: { query: query.q, resultCount: total } });
  }

  // A new search keeps the listing's other filters but starts again at page 1.
  const basePath = preset?.basePath ?? "/marketplace";
  const keptParams = Object.fromEntries(
    Object.entries(rawParams).flatMap(([key, value]) => {
      const v = Array.isArray(value) ? value[0] : value;
      return key === "q" || key === "page" || !v ? [] : [[key, v]];
    }),
  );

  const origin = resolveSiteUrl().replace(/\/$/, "");
  const isLanding = landing.heading !== "Marketplace";
  const structuredData = landing.noindex
    ? []
    : [
        breadcrumbJsonLd(origin, [{ name: "Marketplace", path: "/marketplace" }, ...(isLanding ? [{ name: landing.heading, path: landing.canonicalPath }] : [])]),
        collectionPageJsonLd(origin, {
          name: landing.heading === "Marketplace" ? "Forex trading bots and indicators" : landing.heading,
          description: landing.description,
          path: landing.canonicalPath,
          items: items.map((p) => ({ name: p.name, path: `/marketplace/${p.slug}` })),
        }),
      ];

  return (
    <main className="mx-auto max-w-6xl flex-1 px-6 py-12">
      {structuredData.length > 0 && <JsonLd data={structuredData} />}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-slate-900">{landing.heading}</h1>
          <p className="mt-1 text-sm text-slate-500">
            {total} product{total === 1 ? "" : "s"}
            {query.q ? ` matching "${query.q}"` : ""}
          </p>
        </div>
        {preset ? (
          <MarketplaceFilters basePath="/marketplace" defaults={{ ...(preset.platform ? { platform: preset.platform } : {}), ...(preset.type ? { type: preset.type } : {}) }} />
        ) : (
          <MarketplaceFilters />
        )}
      </div>

      {/* Above the products, on the right. Enter filters this listing (keeping the other filters); as you type it shows
          matching products on this page and matches from the rest of the site. */}
      <div className="mt-6 flex justify-end">
        <SiteSearch
          label="Search products"
          placeholder="Search products and the site…"
          action={basePath}
          hiddenParams={keptParams}
          defaultValue={query.q ?? ""}
          preferType="product"
          pageItems={items.map((p) => ({
            title: p.name,
            url: `/marketplace/${p.slug}`,
            subtitle: p.shortSummary,
            keywords: `${p.platform} ${p.type} ${p.category?.name ?? ""}`,
          }))}
          className="w-full sm:w-96"
        />
      </div>

      {items.length === 0 ? (
        <p className="mt-8 text-slate-500">
          No products match these filters yet. Try different filters, or check back soon as sellers
          publish new Expert Advisors and indicators.
        </p>
      ) : (
        <>
          {/* Cards use <h3>; this keeps the outline h1 > h2 > h3 for screen readers and crawlers. */}
          <h2 className="sr-only">Product listings</h2>
          <div className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {items.map((product) => (
              <ProductCard key={product.id} product={product} isFavorited={favoriteIds.has(product.id)} />
            ))}
          </div>
          <Pagination page={page} pageSize={pageSize} total={total} basePath={basePath} searchParams={rawParams} />
        </>
      )}
      <PartnershipInlineLink
        placement="marketplace"
        lead="Know traders who'd use tools like these? Share Nuru Markets and earn commission on eligible referred sales —"
        label="become a Nuru Markets Partner"
        className="mt-10 border-t border-slate-200 pt-6 text-center"
      />
    </main>
  );
}

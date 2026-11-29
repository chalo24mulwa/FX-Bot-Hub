import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";
import { ProductCard } from "@/components/marketplace/product-card";
import { HeroChart } from "@/components/market/hero-chart";
import { SiteSearch } from "@/components/search/site-search";
import { cn } from "@/lib/utils";
import { db } from "@/lib/db";
import { listFeaturedProducts, listNewestProducts } from "@/server/services/product-service";
import { MARKETPLACE_CONFIG } from "@/config/marketplace";
import { cacheWrap } from "@/lib/cache";
import { PartnershipSection } from "@/components/partnership/partnership-cta";
import { resolveSiteUrl } from "@/lib/site-url";
import { HOME_TITLE, pageMetadata, SITE_DESCRIPTION } from "@/lib/seo/site";
import { organizationJsonLd, websiteJsonLd } from "@/lib/seo/jsonld";
import { serializeJsonLd } from "@/lib/seo/jsonld";

// Homepage sections are DB-driven and should reflect new listings quickly.
export const dynamic = "force-dynamic";

// The <title>, description, Open Graph and structured data carry the brand ("Nuru Markets"), with the former name as an alternate.
export const metadata: Metadata = pageMetadata({ title: HOME_TITLE, description: SITE_DESCRIPTION, path: "/" });

// Organization + WebSite structured data: describes only what the site is (the brand, its alternate names, URL and logo).
// Rendered as a plain <script>, with "<" escaped so the JSON can't close the tag early.
function homeJsonLd() {
  const siteUrl = resolveSiteUrl().replace(/\/$/, "");
  return serializeJsonLd([organizationJsonLd(siteUrl), websiteJsonLd(siteUrl)]);
}

async function getCategories() {
  return cacheWrap("homepage:categories", 1800, () =>
    db.productCategory.findMany({
      where: { parentId: null },
      orderBy: { name: "asc" },
      take: 8,
      include: { _count: { select: { products: true } } },
    })
  );
}

export default async function HomePage() {
  const [featured, newest, categories] = await Promise.all([
    listFeaturedProducts(MARKETPLACE_CONFIG.featuredLimit),
    listNewestProducts(MARKETPLACE_CONFIG.newestLimit),
    getCategories(),
  ]);

  return (
    <main className="flex-1">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: homeJsonLd() }} />
      <section className="border-b border-slate-200 bg-gradient-to-b from-slate-50 to-white">
        <div className="text-left">
          <HeroChart defaultSymbol="EUR/USD" />
        </div>
        <div className="mx-auto max-w-6xl px-6 py-12 text-center sm:py-16">
          <h1 className="flex justify-center">
            <Image
              src="/brand/nuru-markets-logo.png"
              alt="Nuru Markets"
              width={900}
              height={153}
              sizes="(min-width: 640px) 520px, 90vw"
              className="h-auto w-full max-w-[22rem] sm:max-w-[32rem]"
              priority
            />
          </h1>
          <p className="mx-auto mt-4 max-w-2xl text-lg text-slate-600">
            Forex trading tools and market insights: Expert Advisors, indicators, and trading
            signals for MT4 &amp; MT5 — plus a live market chart and news calendar to trade around.
          </p>
          <div className="mt-8 flex flex-wrap justify-center gap-3 max-sm:flex-col max-sm:items-stretch">
            <Link href="/marketplace" className={cn(buttonVariants({ size: "lg" }))}>
              Browse the marketplace
            </Link>
            <Link href="/calendar" className={cn(buttonVariants({ variant: "outline", size: "lg" }))}>
              News Calendar
            </Link>
          </div>
        </div>
      </section>

      {/* Site search, right below the hero: matches the products shown on this page instantly and the whole site as you type. */}
      <div className="mx-auto flex max-w-6xl justify-end px-6 pt-8">
        <SiteSearch
          label="Search Nuru Markets"
          placeholder="Search products, guides, news, brokers…"
          pageItems={[...featured, ...newest]
            .filter((p, i, all) => all.findIndex((x) => x.id === p.id) === i)
            .map((p) => ({ title: p.name, url: `/marketplace/${p.slug}`, subtitle: p.shortSummary, keywords: `${p.platform} ${p.type}` }))}
          className="w-full sm:w-[28rem]"
        />
      </div>

      {categories.length > 0 && (
        <section className="mx-auto max-w-6xl px-6 py-12">
          <h2 className="text-xl font-semibold text-slate-900">Browse by category</h2>
          <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
            {categories.map((category) => (
              <Link
                key={category.id}
                href={`/marketplace?categorySlug=${category.slug}`}
                className="rounded-lg border border-slate-200 p-4 text-center transition-colors hover:border-slate-300 hover:bg-slate-50"
              >
                <p className="font-medium text-slate-900">{category.name}</p>
                <p className="text-xs text-slate-500">{category._count.products} products</p>
              </Link>
            ))}
          </div>
        </section>
      )}

      {featured.length > 0 && (
        <section className="mx-auto max-w-6xl px-6 py-12">
          <div className="flex items-center justify-between">
            <h2 className="text-xl font-semibold text-slate-900">Featured products</h2>
            <Link href="/marketplace?featured=true" className="text-sm text-blue-600 hover:underline">
              View all
            </Link>
          </div>
          <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {featured.map((product) => (
              <ProductCard key={product.id} product={product} />
            ))}
          </div>
        </section>
      )}

      <section className="mx-auto max-w-6xl px-6 py-12">
        <div className="flex items-center justify-between">
          <h2 className="text-xl font-semibold text-slate-900">New arrivals</h2>
          <Link href="/marketplace?sort=newest" className="text-sm text-blue-600 hover:underline">
            View all
          </Link>
        </div>
        {newest.length === 0 ? (
          <p className="mt-4 text-slate-500">
            New Expert Advisors and indicators will appear here as sellers publish them.{" "}
            <Link href="/marketplace" className="text-blue-600 hover:underline">
              Browse the marketplace
            </Link>
            .
          </p>
        ) : (
          <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {newest.map((product) => (
              <ProductCard key={product.id} product={product} />
            ))}
          </div>
        )}
      </section>

      {/* Partnership: after the product sections, so browsing stays the page's main job. */}
      <PartnershipSection placement="home" />
    </main>
  );
}

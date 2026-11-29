import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { searchGuideContent, searchSitePages, searchTutorialContent } from "./site-content";
import { normalizeQuery, searchTerms } from "./terms";
import { SEARCH_ENTITY_TYPES, type SearchEntityType, type SearchOptions, type SearchResult, type SearchService } from "./types";

const DAY_MS = 24 * 60 * 60 * 1000;

/** Every query word must appear in at least one of the fields (case-insensitive). */
function everyTermIn<T>(terms: string[], fields: ((term: string) => T)[]): { AND: { OR: T[] }[] } {
  return { AND: terms.map((term) => ({ OR: fields.map((field) => field(term)) })) };
}

const contains = (term: string) => ({ contains: term, mode: "insensitive" as const });

// Postgres full-text search over products.searchVector (a tsvector kept in
// sync by a DB trigger — see prisma/migrations/*_search_indexes). Swap this
// implementation for an Elasticsearch/OpenSearch-backed one later by
// implementing SearchService and changing the export in ./index — nothing
// outside this folder should need to change.
export class PostgresSearchService implements SearchService {
  async searchProductIds(query: string, limit = 50): Promise<string[]> {
    const trimmed = query.trim();
    if (!trimmed) return [];

    const rows = await db.$queryRaw<{ id: string }[]>`
      SELECT id FROM products
      WHERE "searchVector" @@ websearch_to_tsquery('english', ${trimmed})
      ORDER BY ts_rank("searchVector", websearch_to_tsquery('english', ${trimmed})) DESC
      LIMIT ${limit}
    `;

    if (rows.length > 0) return rows.map((r) => r.id);

    // Fallback for short/partial queries that websearch_to_tsquery treats as
    // empty (e.g. a single 2-letter token) — trigram similarity on name.
    const fallback = await db.$queryRaw<{ id: string }[]>`
      SELECT id FROM products
      WHERE name ILIKE ${"%" + trimmed + "%"}
      ORDER BY similarity(name, ${trimmed}) DESC
      LIMIT ${limit}
    `;
    return fallback.map((r) => r.id);
  }

  /**
   * Products use the ranked tsvector search above; guides, tutorials and site pages are searched in memory (they are
   * code, not rows); everything else is a bounded, case-insensitive match where every query word must appear (plain
   * ILIKE — those tables have no search-vector column). One failing source never fails the whole search.
   */
  async search(query: string, options: SearchOptions = {}): Promise<SearchResult[]> {
    const q = normalizeQuery(query);
    const terms = searchTerms(q);
    if (terms.length === 0) return [];
    const types = new Set<SearchEntityType>(options.types?.length ? options.types : SEARCH_ENTITY_TYPES);
    const limit = Math.min(Math.max(options.limit ?? 20, 1), 50);

    const sources: [SearchEntityType, () => Promise<SearchResult[]> | SearchResult[]][] = [
      ["product", () => this.searchProducts(q, limit)],
      ["page", () => searchSitePages(q, limit)],
      ["guide", () => searchGuideContent(q, limit)],
      ["tutorial", () => searchTutorialContent(q, limit)],
      ["news", () => this.searchNews(terms, limit)],
      ["calendar", () => this.searchCalendar(terms, limit)],
      ["signal", () => this.searchSignals(terms, limit)],
      ["community", () => this.searchCommunity(terms, limit)],
      ["broker", () => this.searchBrokers(terms, limit)],
      ["vps", () => this.searchVps(terms, limit)],
    ];

    const settled = await Promise.allSettled(
      sources.filter(([type]) => types.has(type)).map(async ([, run]) => run()),
    );
    return settled.flatMap((r) => (r.status === "fulfilled" ? r.value : []));
  }

  private async searchProducts(query: string, limit: number): Promise<SearchResult[]> {
    const ids = await this.searchProductIds(query, limit);
    if (ids.length === 0) return [];
    const products = await db.product.findMany({
      where: { id: { in: ids }, status: "PUBLISHED" },
      select: { id: true, name: true, slug: true, shortSummary: true },
    });
    const order = new Map(ids.map((id, i) => [id, i]));
    return products
      .sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0))
      .map((p) => ({ id: p.id, type: "product" as const, title: p.name, subtitle: p.shortSummary, url: `/marketplace/${p.slug}` }));
  }

  private async searchNews(terms: string[], limit: number): Promise<SearchResult[]> {
    const where: Prisma.NewsArticleWhereInput = {
      status: "PUBLISHED",
      ...everyTermIn<Prisma.NewsArticleWhereInput>(terms, [(t) => ({ title: contains(t) }), (t) => ({ summary: contains(t) })]),
    };
    const articles = await db.newsArticle.findMany({
      where,
      orderBy: { publishedAt: "desc" },
      take: limit,
      select: { id: true, title: true, slug: true, sourceName: true },
    });
    return articles.map((a) => ({ id: a.id, type: "news" as const, title: a.title, subtitle: a.sourceName, url: `/news/${a.slug}` }));
  }

  /** Bounded to 60 days back and 120 ahead — the calendar accumulates years of rows and must never be scanned whole. */
  private async searchCalendar(terms: string[], limit: number): Promise<SearchResult[]> {
    const now = Date.now();
    const events = await db.economicEvent.findMany({
      where: {
        eventTime: { gte: new Date(now - 60 * DAY_MS), lte: new Date(now + 120 * DAY_MS) },
        status: { not: "CANCELLED" },
        ...everyTermIn<Prisma.EconomicEventWhereInput>(terms, [
          (t) => ({ title: contains(t) }),
          (t) => ({ currency: contains(t) }),
          (t) => ({ country: contains(t) }),
        ]),
      },
      orderBy: { eventTime: "asc" },
      take: limit * 3,
      select: { id: true, title: true, currency: true, eventTime: true },
    });
    // Upcoming releases first, then the most recent past ones.
    const upcoming = events.filter((e) => e.eventTime.getTime() >= now);
    const past = events.filter((e) => e.eventTime.getTime() < now).reverse();
    return [...upcoming, ...past].slice(0, limit).map((e) => ({
      id: e.id,
      type: "calendar" as const,
      title: e.title,
      subtitle: `${e.currency} · ${e.eventTime.toISOString().slice(0, 10)}`,
      url: `/calendar/event/${e.id}`,
    }));
  }

  private async searchSignals(terms: string[], limit: number): Promise<SearchResult[]> {
    const signals = await db.signal.findMany({
      where: {
        status: { not: "CANCELLED" },
        ...everyTermIn<Prisma.SignalWhereInput>(terms, [
          (t) => ({ instrument: contains(t) }),
          (t) => ({ provider: { displayName: contains(t) } }),
        ]),
      },
      orderBy: { publishedAt: "desc" },
      take: limit,
      select: { id: true, instrument: true, direction: true, provider: { select: { displayName: true } } },
    });
    return signals.map((s) => ({
      id: s.id,
      type: "signal" as const,
      title: `${s.instrument} ${s.direction}`,
      subtitle: s.provider.displayName,
      url: `/signals/${s.id}`,
    }));
  }

  private async searchCommunity(terms: string[], limit: number): Promise<SearchResult[]> {
    const posts = await db.communityPost.findMany({
      where: {
        status: "PUBLISHED",
        ...everyTermIn<Prisma.CommunityPostWhereInput>(terms, [
          (t) => ({ title: contains(t) }),
          (t) => ({ content: contains(t) }),
          (t) => ({ instrument: contains(t) }),
          (t) => ({ tags: { has: t } }),
        ]),
      },
      orderBy: { lastActivityAt: "desc" },
      take: limit,
      select: { id: true, title: true, category: { select: { name: true } } },
    });
    return posts.map((p) => ({ id: p.id, type: "community" as const, title: p.title, subtitle: p.category.name, url: `/community/post/${p.id}` }));
  }

  private async searchBrokers(terms: string[], limit: number): Promise<SearchResult[]> {
    const brokers = await db.broker.findMany({
      where: {
        status: "PUBLISHED",
        ...everyTermIn<Prisma.BrokerWhereInput>(terms, [
          (t) => ({ name: contains(t) }),
          (t) => ({ tagline: contains(t) }),
          (t) => ({ whySelected: contains(t) }),
          (t) => ({ regulation: contains(t) }),
        ]),
      },
      orderBy: { position: "asc" },
      take: limit,
      select: { id: true, name: true, slug: true, tagline: true },
    });
    return brokers.map((b) => ({ id: b.id, type: "broker" as const, title: b.name, subtitle: b.tagline, url: `/best-brokers/${b.slug}` }));
  }

  private async searchVps(terms: string[], limit: number): Promise<SearchResult[]> {
    const providers = await db.vpsProvider.findMany({
      where: {
        status: "PUBLISHED",
        ...everyTermIn<Prisma.VpsProviderWhereInput>(terms, [
          (t) => ({ name: contains(t) }),
          (t) => ({ headline: contains(t) }),
          (t) => ({ description: contains(t) }),
        ]),
      },
      orderBy: { position: "asc" },
      take: limit,
      select: { id: true, name: true, slug: true, headline: true },
    });
    return providers.map((v) => ({ id: v.id, type: "vps" as const, title: v.name, subtitle: v.headline, url: `/vps/${v.slug}` }));
  }
}

/**
 * Everything the site-wide search covers. Order here is the order groups are shown in (the search page and the
 * search box's suggestions), unless a page asks for its own type first.
 */
export const SEARCH_ENTITY_TYPES = [
  "product",
  "page",
  "guide",
  "tutorial",
  "news",
  "calendar",
  "signal",
  "community",
  "broker",
  "vps",
] as const;

export type SearchEntityType = (typeof SEARCH_ENTITY_TYPES)[number];

export const SEARCH_TYPE_LABELS: Record<SearchEntityType, string> = {
  product: "Products",
  page: "Pages",
  guide: "Guides",
  tutorial: "Tutorials",
  news: "News articles",
  calendar: "News calendar",
  signal: "Signals",
  community: "Community",
  broker: "Brokers",
  vps: "VPS providers",
};

export function isSearchEntityType(value: unknown): value is SearchEntityType {
  return typeof value === "string" && (SEARCH_ENTITY_TYPES as readonly string[]).includes(value);
}

export interface SearchResult {
  id: string;
  type: SearchEntityType;
  title: string;
  subtitle?: string | null;
  url: string;
}

export interface SearchOptions {
  types?: SearchEntityType[];
  /** Results per type (not in total). */
  limit?: number;
}

export interface SearchService {
  /** Ranked product ids matching the query, best match first — the
   * marketplace listing's own filter uses this directly (see
   * buildProductWhere in src/repositories/product-repository.ts). */
  searchProductIds(query: string, limit?: number): Promise<string[]>;
  /**
   * Site-wide search across every public surface: products, site pages, guides, tutorials, news, the news
   * calendar, signals, community posts, brokers and VPS providers. Swapping to OpenSearch/Elasticsearch later
   * means implementing this same interface and changing the export in ./index — nothing outside this folder
   * should need to change.
   */
  search(query: string, options?: SearchOptions): Promise<SearchResult[]>;
}

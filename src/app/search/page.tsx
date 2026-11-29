import type { Metadata } from "next";
import Link from "next/link";
import { auth } from "@/lib/auth";
import { track } from "@/lib/analytics/track";
import { searchService, SEARCH_ENTITY_TYPES, SEARCH_TYPE_LABELS, isSearchEntityType, type SearchEntityType, type SearchResult } from "@/lib/search";
import { normalizeQuery } from "@/lib/search/terms";
import { pageMetadata } from "@/lib/seo/site";
import { SiteSearch } from "@/components/search/site-search";
import { cn } from "@/lib/utils";

export const dynamic = "force-dynamic";

// Results pages are thin, query-shaped duplicates of real pages: never indexed, but their links are followed.
export const metadata: Metadata = pageMetadata({
  title: "Search",
  description: "Search Nuru Markets: products, guides, tutorials, news, the news calendar, signals, community posts, brokers and VPS providers.",
  path: "/search",
  noindex: true,
});

const PER_TYPE_OVERVIEW = 6;
const PER_TYPE_FOCUSED = 50;

interface SearchPageProps {
  searchParams: Promise<{ q?: string | string[]; type?: string | string[]; from?: string | string[] }>;
}

const first = (v?: string | string[]) => (Array.isArray(v) ? v[0] : v);

function href(params: Record<string, string | undefined>) {
  const search = new URLSearchParams(Object.entries(params).filter((e): e is [string, string] => Boolean(e[1]))).toString();
  return search ? `/search?${search}` : "/search";
}

export default async function SearchPage({ searchParams }: SearchPageProps) {
  const params = await searchParams;
  const q = normalizeQuery(first(params.q));
  const type = isSearchEntityType(first(params.type)) ? (first(params.type) as SearchEntityType) : undefined;
  const from = isSearchEntityType(first(params.from)) ? (first(params.from) as SearchEntityType) : undefined;

  const results: SearchResult[] = q
    ? await searchService.search(q, type ? { types: [type], limit: PER_TYPE_FOCUSED } : { limit: PER_TYPE_OVERVIEW })
    : [];

  if (q) {
    const session = await auth();
    void track({ type: "SEARCH", userId: session?.user.id, metadata: { query: q, resultCount: results.length } });
  }

  // The page the search came from (e.g. News Articles) leads; the rest follow the usual order.
  const order: SearchEntityType[] = from ? [from, ...SEARCH_ENTITY_TYPES.filter((t) => t !== from)] : [...SEARCH_ENTITY_TYPES];
  const groups = order
    .map((t) => ({ type: t, items: results.filter((r) => r.type === t) }))
    .filter((g) => g.items.length > 0);
  const capped = (count: number) => !type && count >= PER_TYPE_OVERVIEW;

  return (
    <main className="mx-auto max-w-5xl flex-1 px-6 py-12">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-slate-900">Search</h1>
          <p className="mt-1 text-sm text-slate-500">
            {!q
              ? "Search products, guides, tutorials, news, the calendar, signals, the community, brokers and VPS providers."
              : results.length === 0
                ? `No results for “${q}”.`
                : `Results for “${q}”${type ? ` in ${SEARCH_TYPE_LABELS[type]}` : ""}`}
          </p>
        </div>
        <SiteSearch
          key={q}
          label="Search Nuru Markets"
          defaultValue={q}
          hiddenParams={type ? { type } : {}}
          preferType={type ?? from}
          className="w-full sm:w-96"
        />
      </div>

      {q && (groups.length > 0 || type) && (
        <nav aria-label="Filter results by type" className="mt-6">
          <ul className="flex flex-wrap gap-2">
            <li>
              <Link href={href({ q, from })} aria-current={!type ? "page" : undefined} className={chip(!type)}>
                All
              </Link>
            </li>
            {(type ? [type] : groups.map((g) => g.type)).map((t) => {
              const count = results.filter((r) => r.type === t).length;
              return (
                <li key={t}>
                  <Link href={href({ q, type: t, from })} aria-current={type === t ? "page" : undefined} className={chip(type === t)}>
                    {SEARCH_TYPE_LABELS[t]} <span className="ml-1 opacity-70">{capped(count) ? `${count}+` : count}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>
      )}

      {q && groups.length === 0 && (
        <div className="mt-8 rounded-xl border border-dashed border-slate-300 p-6 text-sm text-slate-600">
          <p>Nothing on Nuru Markets matches every word of “{q}”. Try fewer or different words, or browse:</p>
          <ul className="mt-3 flex flex-wrap gap-x-5 gap-y-2 font-medium text-violet-700">
            <li><Link href="/marketplace" className="underline">Marketplace</Link></li>
            <li><Link href="/calendar" className="underline">News Calendar</Link></li>
            <li><Link href="/guides" className="underline">Guides</Link></li>
            <li><Link href="/tutorials" className="underline">Tutorials</Link></li>
            <li><Link href="/community" className="underline">Community</Link></li>
          </ul>
        </div>
      )}

      <div className="mt-8 space-y-10">
        {groups.map((group) => (
          <section key={group.type} aria-labelledby={`results-${group.type}`}>
            <div className="flex items-baseline justify-between gap-3 border-b border-slate-200 pb-2">
              <h2 id={`results-${group.type}`} className="text-lg font-semibold text-slate-900">
                {SEARCH_TYPE_LABELS[group.type]}
              </h2>
              {capped(group.items.length) && (
                <Link href={href({ q, type: group.type, from })} className="text-sm font-medium text-violet-700 hover:underline">
                  Show all {SEARCH_TYPE_LABELS[group.type].toLowerCase()}
                </Link>
              )}
            </div>
            <ul className="divide-y divide-slate-100">
              {group.items.map((item) => (
                <li key={`${item.type}:${item.id}`}>
                  <Link href={item.url} className="block py-3 hover:bg-slate-50">
                    <span className="block font-medium text-slate-900">{item.title}</span>
                    {item.subtitle && <span className="mt-0.5 line-clamp-2 block text-sm text-slate-500">{item.subtitle}</span>}
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </main>
  );
}

function chip(active: boolean) {
  return cn(
    "inline-flex rounded-full border px-3.5 py-1.5 text-sm font-medium transition",
    active ? "border-violet-600 bg-violet-600 text-white" : "border-slate-300 bg-white text-slate-700 hover:border-violet-300 hover:text-violet-800",
  );
}

/**
 * Pure, dependency-free search helpers shared by the server (site-wide search) and the browser (the search box's
 * "On this page" matches). Unit-tested in search.test.ts. No imports, so it is safe to bundle for the client.
 */

export const MAX_SEARCH_QUERY_LENGTH = 100;
const MAX_TERMS = 6;

/** Collapses whitespace, trims and caps a raw query. */
export function normalizeQuery(raw: unknown): string {
  const value = Array.isArray(raw) ? raw[0] : raw;
  return typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, MAX_SEARCH_QUERY_LENGTH) : "";
}

/** Lower-cased, de-duplicated query words (at most six). */
export function searchTerms(query: string): string[] {
  const words = normalizeQuery(query).toLowerCase().split(" ").filter(Boolean);
  return [...new Set(words)].slice(0, MAX_TERMS);
}

/**
 * Scores one item against the terms: every term must appear in at least one field, and a hit in an earlier
 * (heavier) field scores more. Returns 0 when any term is missing, so 0 means "no match".
 */
export function scoreFields(fields: { text: string | null | undefined; weight: number }[], terms: string[]): number {
  if (terms.length === 0) return 0;
  const lowered = fields.map((f) => ({ text: (f.text ?? "").toLowerCase(), weight: f.weight }));
  let score = 0;
  for (const term of terms) {
    let best = 0;
    for (const f of lowered) if (f.weight > best && f.text.includes(term)) best = f.weight;
    if (best === 0) return 0;
    score += best;
  }
  return score;
}

/** An item listed on the current page, as handed to the search box so it can match without a request. */
export interface PageSearchItem {
  title: string;
  url: string;
  subtitle?: string | null;
  /** Extra words the item should be found by (platform, type, currency, tags…). Not shown. */
  keywords?: string | null;
}

/** The current page's items that match the query, best first (title hits outrank subtitle/keyword hits). */
export function matchPageItems(items: PageSearchItem[], query: string, limit = 6): PageSearchItem[] {
  const terms = searchTerms(query);
  if (terms.length === 0) return [];
  return items
    .map((item, order) => ({
      item,
      order,
      score: scoreFields(
        [
          { text: item.title, weight: 5 },
          { text: item.subtitle, weight: 2 },
          { text: item.keywords, weight: 1 },
        ],
        terms,
      ),
    }))
    .filter((r) => r.score > 0)
    .sort((a, b) => b.score - a.score || a.order - b.order)
    .slice(0, limit)
    .map((r) => r.item);
}

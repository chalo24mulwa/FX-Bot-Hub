"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Search } from "lucide-react";
import { cn } from "@/lib/utils";
import { matchPageItems, normalizeQuery, type PageSearchItem } from "@/lib/search/terms";
import { SEARCH_ENTITY_TYPES, SEARCH_TYPE_LABELS, type SearchEntityType, type SearchResult } from "@/lib/search/types";

export interface SiteSearchProps {
  /** Accessible name of the search box. */
  label: string;
  placeholder?: string;
  /**
   * Where a submitted search goes. A listing that filters itself by `?q=` (the marketplace) passes its own path;
   * everything else uses the site-wide results page (default).
   */
  action?: string;
  /** Query-string values kept when the search is submitted (the listing's other filters). */
  hiddenParams?: Record<string, string>;
  defaultValue?: string;
  /** What this page lists, so the box can match it instantly ("On this page"). */
  pageItems?: PageSearchItem[];
  /** The result type this page is about; its site-wide group is listed first. */
  preferType?: SearchEntityType;
  className?: string;
}

type Option = { key: string; url: string; title: string; subtitle?: string | null; group: string };

const MIN_CHARS = 2;
const SUGGEST_DELAY_MS = 220;
const PER_TYPE = 3;
const MAX_REMOTE = 12;

function buildUrl(path: string, params: Record<string, string>): string {
  const search = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== "")).toString();
  return search ? `${path}?${search}` : path;
}

/**
 * The site's search box. Typing shows two kinds of match side by side: the items listed on the current page (matched
 * in the browser, no request) and matches from the whole site (products, pages, guides, tutorials, news, the
 * calendar, signals, community posts, brokers and VPS providers, via /api/search). Enter submits the search to
 * `action` — a plain GET form, so it also works before JavaScript loads.
 */
export function SiteSearch({ label, placeholder = "Search Nuru Markets…", action = "/search", hiddenParams = {}, defaultValue = "", pageItems, preferType, className }: SiteSearchProps) {
  const router = useRouter();
  const id = useId();
  const listId = `${id}-list`;
  const rootRef = useRef<HTMLDivElement>(null);
  const [value, setValue] = useState(defaultValue);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [remote, setRemote] = useState<{ query: string; results: SearchResult[] } | null>(null);
  const [failed, setFailed] = useState(false);

  const query = normalizeQuery(value);
  const ready = query.length >= MIN_CHARS;

  // Site-wide suggestions, debounced; a newer keystroke cancels the request in flight.
  useEffect(() => {
    if (!ready) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`/api/search?${new URLSearchParams({ q: query, limit: String(PER_TYPE), suggest: "1" })}`, { signal: controller.signal });
        if (!res.ok) throw new Error(String(res.status));
        const data = (await res.json()) as { results: SearchResult[] };
        setRemote({ query, results: data.results });
        setFailed(false);
      } catch (error) {
        if ((error as Error).name !== "AbortError") setFailed(true);
      }
    }, SUGGEST_DELAY_MS);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query, ready]);

  // Close when focus or a click lands outside the box.
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);

  const pageMatches = useMemo(() => (ready && pageItems ? matchPageItems(pageItems, query, 5) : []), [pageItems, query, ready]);
  const loading = ready && remote?.query !== query && !failed;

  const options: Option[] = useMemo(() => {
    if (!ready) return [];
    const list: Option[] = pageMatches.map((item) => ({ key: `page:${item.url}`, url: item.url, title: item.title, subtitle: item.subtitle, group: "On this page" }));
    const shown = new Set(list.map((o) => o.url));
    const results = remote?.query === query ? remote.results : [];
    const order = preferType ? [preferType, ...SEARCH_ENTITY_TYPES.filter((t) => t !== preferType)] : [...SEARCH_ENTITY_TYPES];
    let remoteCount = 0;
    for (const type of order) {
      for (const r of results.filter((x) => x.type === type)) {
        if (shown.has(r.url) || remoteCount >= MAX_REMOTE) continue;
        shown.add(r.url);
        remoteCount += 1;
        list.push({ key: `${r.type}:${r.id}`, url: r.url, title: r.title, subtitle: r.subtitle, group: SEARCH_TYPE_LABELS[r.type] });
      }
    }
    list.push({ key: "all", url: buildUrl("/search", { q: query, from: preferType ?? "" }), title: `See all results for “${query}”`, group: "" });
    return list;
  }, [pageMatches, preferType, query, ready, remote]);

  const remoteShown = options.filter((o) => o.group && o.group !== "On this page").length;

  function go(url: string) {
    setOpen(false);
    setActive(-1);
    router.push(url);
  }

  function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (open && active >= 0 && options[active]) return go(options[active].url);
    go(buildUrl(action, { ...hiddenParams, q: query }));
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      if (options.length === 0) return;
      e.preventDefault();
      setOpen(true);
      const step = e.key === "ArrowDown" ? 1 : -1;
      // Cycles through the options and back to the text box itself (-1).
      setActive((i) => {
        const next = i + step;
        if (next >= options.length) return -1;
        if (next < -1) return options.length - 1;
        return next;
      });
    } else if (e.key === "Escape") {
      if (open) {
        e.preventDefault();
        setOpen(false);
        setActive(-1);
      }
    }
  }

  const showPanel = open && ready;

  // z-[35]: above product cards (their favourite buttons are z-30) so the suggestions are never covered, and below the
  // sticky header (z-40) so they scroll under it.
  return (
    <div ref={rootRef} className={cn("relative z-[35]", className)}>
      <form action={action} method="get" role="search" aria-label={label} onSubmit={onSubmit}>
        {Object.entries(hiddenParams).map(([name, v]) => (
          <input key={name} type="hidden" name={name} value={v} />
        ))}
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden="true" />
        <input
          type="search"
          name="q"
          value={value}
          onChange={(e) => {
            setValue(e.target.value);
            setOpen(true);
            setActive(-1);
          }}
          onFocus={() => setOpen(true)}
          onKeyDown={onKeyDown}
          placeholder={placeholder}
          aria-label={label}
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={showPanel}
          aria-controls={listId}
          aria-activedescendant={showPanel && active >= 0 ? `${id}-opt-${active}` : undefined}
          autoComplete="off"
          enterKeyHint="search"
          maxLength={100}
          className="h-11 w-full rounded-full border border-slate-300 bg-white pl-10 pr-4 text-sm text-slate-900 shadow-sm placeholder:text-slate-400 focus:border-violet-500 focus:outline-none focus:ring-2 focus:ring-violet-200"
        />
      </form>

      <p className="sr-only" aria-live="polite">
        {showPanel && !loading ? `${options.length - 1} suggestion${options.length - 1 === 1 ? "" : "s"}` : ""}
      </p>

      {showPanel && (
        <div className="absolute right-0 top-full z-30 mt-2 w-full overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl sm:w-[min(32rem,calc(100vw-2rem))]">
          <ul id={listId} role="listbox" aria-label={`Suggestions for ${query}`} className="max-h-[min(70vh,28rem)] overflow-y-auto overscroll-contain py-1">
            {options.map((option, index) => {
              const header = option.group && option.group !== options[index - 1]?.group ? option.group : null;
              const isAll = option.key === "all";
              return (
                <li key={option.key} role="presentation">
                  {header && <p className="px-4 pb-1 pt-3 text-[11px] font-semibold uppercase tracking-wider text-slate-400">{header}</p>}
                  {isAll && (
                    <p className="px-4 py-2 text-xs text-slate-500">
                      {loading ? "Searching the whole site…" : failed ? "Couldn't load site-wide matches. Press Enter to search." : remoteShown === 0 ? "No other matches across the site yet." : null}
                    </p>
                  )}
                  <Link
                    id={`${id}-opt-${index}`}
                    role="option"
                    aria-selected={active === index}
                    href={option.url}
                    tabIndex={-1}
                    onMouseEnter={() => setActive(index)}
                    onClick={() => {
                      setOpen(false);
                      setActive(-1);
                    }}
                    className={cn(
                      "block px-4 py-2 text-sm",
                      isAll ? "border-t border-slate-100 font-medium text-violet-700" : "text-slate-900",
                      active === index && "bg-violet-50",
                    )}
                  >
                    <span className="block truncate">{option.title}</span>
                    {option.subtitle && <span className="block truncate text-xs text-slate-500">{option.subtitle}</span>}
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
}

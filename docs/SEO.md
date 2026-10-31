# SEO and Google indexing

This is the single reference for how the site tells search engines what it is. Nothing here changes what visitors see: all of it
lives in metadata, structured data, `robots.txt`, `sitemap.xml` and URLs.

## Two names, on purpose

| Name | Where it appears |
| --- | --- |
| **FX Bot Hub** (`SITE_NAME`) | The interface: logo, on-page copy, emails. Unchanged. |
| **Forex Bot Hub** (`SEO_BRAND`) | What search engines are told: the `<title>` suffix and homepage title, `og:site_name`, `applicationName`, Organization/WebSite structured data (with `FX Bot Hub` and `FXBotHub` as alternate names), meta descriptions. **Never** in the visible body of a page (an e2e test asserts the homepage's visible text does not contain it). |

Both live in `src/lib/seo/site.ts`. The broker and VPS pages keep their exact, separately briefed titles ("… | FXBotHub").

## URLs

- Sitemap: `https://fxbothub.com/sitemap.xml` (built per request from the database, so new products, articles, community posts,
  brokers and VPS providers appear without a deploy; products carry an image entry for their cover photo).
- Robots: `https://fxbothub.com/robots.txt` — allows everything except `/admin /seller /dashboard /api /cart /invoices`; it explicitly
  allows `/api/storage/public/`, `/api/brokers/*/logo`, `/api/vps/*/logo|cover` (the longest matching rule wins), because product
  covers and logos are served from there and would otherwise be unfetchable for image search and link previews.
  `/auth/*` is deliberately **not** blocked: those pages carry `noindex` and Google can only see that if it may crawl them.
- One host: `www.fxbothub.com` 308-redirects to `https://fxbothub.com` (`next.config.ts`).
- Clean landing URLs for the views people search for: `/mt5-expert-advisors`, `/mt4-expert-advisors`, `/forex-trading-bots`,
  `/forex-indicators`. The header's old query-string addresses (`/marketplace?platform=MT5&type=EA`) keep working and canonicalise to them.
  The mapping and each view's title/description are in `src/lib/seo/marketplace-landing.ts` (unit-tested).

## How a page gets its metadata

- `pageMetadata({ title, description, path })` (`src/lib/seo/site.ts`): title, description, a self-referencing canonical, Open Graph
  and Twitter tags (same title in all three), `noindex` on request. The brand suffix is added unless that would push the title past
  what a results page shows (`fitTitle`). `trimDescription()` keeps generated descriptions to ~158 characters at a word boundary.
- Dynamic pages build theirs from their data in `generateMetadata`: products (`<name> — MT5 Expert Advisor`, summary + seller + price),
  news articles (`type: "article"` with dates), community posts and categories, calendar currencies, signal providers, guides, tutorials.
  A newly published item gets all of this and its sitemap entry automatically; there is nothing to configure.
- Titles are written for search ("Forex Economic Calendar — Live Economic Events", "Live Forex News", "Forex Trading Signals", "Forex
  Trading Bots: MT4 & MT5 Expert Advisors") while the visible headings keep their names ("News Calendar", "News Articles").
- **noindex** (all still crawlable so Google can read it): `/auth/*`, `/marketplace?q=…`, `/community/search`, `/partnership/join`,
  `/analysis` (placeholder), non-published community posts, 404s. Signed-out visits to `/dashboard /admin /seller /cart` redirect to the
  (noindex) sign-in page. Private areas are also in `robots.txt`.

## Structured data (`src/lib/seo/jsonld.ts`, rendered by `<JsonLd>`)

Pure builders, unit-tested (`seo.test.ts`), serialised with `<` escaped so seller or member text can never close the script tag.
Organization + WebSite (home); BreadcrumbList (marketplace views, products, calendar, currency calendars, news and articles, signals and
providers, community and categories, insights, partnership, guides, tutorials, brokers, VPS, developer resources); CollectionPage + ItemList
(marketplace views, listing exactly what the page lists); Product with the **offer price** buyers pay (and `aggregateRating` **only when
real reviews exist**); NewsArticle (summary attributed to its source, this site as publisher); Article/TechArticle (guides, tutorials);
FAQPage (brokers, VPS — the FAQ is visible on the page). No Review markup and no ratings without reviews: structured data must describe
what the page shows.

## Adding a new public page

1. `export const metadata = pageMetadata({ title, description, path })` (or `generateMetadata` for dynamic routes).
2. One `<h1>`; sections under it as `<h2>`.
3. Add it to `src/app/sitemap.ts` if it is indexable; leave it out (and `noindex` it) if it is private or thin.
4. Add a `<JsonLd data={breadcrumbJsonLd(origin, [...])} />`.
5. Make sure something links to it (footer, menu or a hub page). `e2e/seo.spec.ts` covers the shared rules.

## Google Search Console — what to do (you, once)

No Search Console property or verification tag existed in the project. Verification needs your Google account, so it is a manual step:

1. Open https://search.google.com/search-console → **Add property** → **Domain** → `fxbothub.com`.
2. Google gives a `google-site-verification=…` **TXT** record. In hPanel → **Domains** → `fxbothub.com` → **DNS / Nameservers** → add a
   **TXT** record: name `@`, value exactly as shown. Back in Search Console press **Verify** (DNS can take minutes to hours).
   - A Domain property covers http/https and www/non-www together, which is why DNS verification is the recommended route.
   - If you prefer an HTML-tag property instead, set `GOOGLE_SITE_VERIFICATION` in the Node.js app's environment in hPanel (the content value
     of the tag Google shows) and redeploy; the tag is then emitted on every page. `BING_SITE_VERIFICATION` does the same for Bing.
3. **Sitemaps** → add `sitemap.xml` (full address `https://fxbothub.com/sitemap.xml`). Status should read "Success"; "Discovered URLs" should match
   the number of public pages.
4. **URL inspection** → paste each address → **Test live URL** → **Request indexing**. Priority order:
   `https://fxbothub.com/calendar`, `/mt5-expert-advisors`, `/mt4-expert-advisors`, `/marketplace`, `/developer-resources`, then `/`, `/forex-trading-bots`,
   `/forex-indicators`, `/news`, `/signals`, `/guides`, `/tutorials`, `/best-brokers`, `/vps`, `/community`, `/partnership`.
5. After a few days check **Pages** (indexing) for "Excluded" reasons and **Enhancements** for structured-data warnings. Optionally import the
   property into Bing Webmaster Tools.

Submitting a sitemap or requesting indexing does **not** guarantee indexing or rankings; Google decides, and a new site usually takes days to weeks.
Nothing in this repository can confirm that Google has indexed the site — only Search Console can.

## Checks that run in CI

`src/lib/seo/*.test.ts` (landing views, titles, descriptions, structured data) and `e2e/seo.spec.ts`: robots.txt rules, every sampled sitemap URL
is 200, self-canonical, not noindex and has exactly one `<h1>`; unique titles/descriptions across the key pages; structured data present and
honest; private pages not indexable and absent from the sitemap; clean landing URLs and their canonical twins; a published product appears in
the sitemap (with its image) and disappears when archived; phone pages keep the viewport tag, one `<h1>` and alt text on every image.

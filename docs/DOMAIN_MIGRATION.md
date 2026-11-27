# Domain move: fxbothub.com → nurumarkets.com (Nuru Markets)

The site was **FX Bot Hub** at `fxbothub.com`; it is now **Nuru Markets** at `nurumarkets.com`. This is a domain and branding
move, not a rebuild: same code, same Hostinger deployment, same database, same accounts, orders and files. Nothing in
the database stores the site's own address, so no data has to change. The switch is made with environment variables, and
undoing it is the same steps run in reverse.

## Current setup (since 27 Nov 2026): two Hostinger websites, one app

The move used the **two-website** route from step 1 below. A parked/alias domain was tried first and dropped: the app still
answered on both names, and an hPanel env save silently reverted the URL variables on the shared website.

| | `nurumarkets.com` (primary) | `fxbothub.com` (forwarder) |
| --- | --- | --- |
| hPanel website type | Web App (Node.js), created 27 Nov 2026 | Web App (Node.js), the original |
| Source | GitHub `FX-Bot-Hub`, branch `main`, auto-deploy | same repo and branch, auto-deploy |
| Server path | `~/domains/nurumarkets.com/hbuilds/` | `~/domains/fxbothub.com/hbuilds/` |
| `NEXT_PUBLIC_APP_URL` / `NEXTAUTH_URL` | `https://nurumarkets.com` | `https://nurumarkets.com` |
| `LEGACY_REDIRECT_HOSTS` | not set | `fxbothub.com,www.fxbothub.com` |
| Other variables | identical copies (same `DATABASE_URL`, `AUTH_SECRET`, Google, Resend, market data) | same |
| What it does | serves the whole site and every API | 301s pages / 308s `/api/*` to the same path on nurumarkets.com |

- **Both websites build on every push to `main`.** Each takes ~5 minutes of build time on the shared plan; a deploy is done when
  *nurumarkets.com* serves it.
- **Environment variables live in two places now.** A new or changed secret (e.g. a payment key) has to be added to the
  nurumarkets.com website; the fxbothub.com one only needs the variables above to keep forwarding. `AUTH_SECRET` must stay
  identical on both or sign-ins and signed links break across the redirect.
- The fxbothub.com website still has an unused `ADMIN_INITIAL_PASSWORD`; it was deliberately not copied to nurumarkets.com.
- Env backups on the server: `~/backups/env-*.bak` (copies of the fxbothub.com file before each change).
- **Rollback**: on the fxbothub.com website, delete `LEGACY_REDIRECT_HOSTS` and set both URL variables back to
  `https://fxbothub.com`, Apply changes. The nurumarkets.com website can stay up meanwhile; both talk to the same database.

## What the code already does (shipped)

- **Brand**: "Nuru Markets" everywhere people see it — logo (`public/brand/nuru-markets-logo.png`, made from the owner's
  original, which is kept at `public/brand/nuru-markets-logo-original.webp`), favicon/app icons (`src/app/favicon.ico`,
  `icon.png`, `apple-icon.png`), share image (`public/og-image.png`), header, footer, homepage, page titles, emails, guides,
  tutorials, partnership terms. The former names are kept as `alternateName`s in the Organization/WebSite structured data so
  search engines connect existing links and mentions to the new brand.
- **Every absolute URL comes from `NEXT_PUBLIC_APP_URL`** (canonicals, sitemap, robots.txt, Open Graph, structured data,
  password-reset links). Auth callbacks come from `NEXTAUTH_URL`. There are no hard-coded site addresses left in the app.
- **Host redirects** (`src/lib/seo/host-redirects.ts`, used by `next.config.ts`):
  - `www.<primary host>` → primary host, always.
  - every host in `LEGACY_REDIRECT_HOSTS` → the same path and query on the primary host. Pages get **301**, `/api/*` gets
    **308** so a `POST` (e.g. an Expert Advisor calling `/api/licenses/verify` on the old domain) stays a `POST`.
  - Read at **build time**, so a change to either variable needs a redeploy.
- Reserved sign-up addresses include `admin@nurumarkets.com` as well as `admin@fxbothub.com`; Community usernames
  `nurumarkets`/`nuru` are reserved.
- URLs are unchanged (no page moved), so every old path has an exact equivalent on the new domain. Two guide/tutorial slugs
  still contain "fxbothub" (`/guides/selling-trading-tools-on-fxbothub`, `/tutorials/find-trading-tools-fxbothub`) — kept so
  their search history carries over.

## Steps to finish the move

### 0. Database must be up

The Neon project must be accepting queries. In November 2026 it hit the free plan's compute quota and every page returned 500
(see "Warm-up" in CLAUDE.md). Check the Neon console → **Usage** before starting.

### 1. Attach nurumarkets.com to the existing app (hPanel — owner)

The domain is registered and on Hostinger DNS, but currently shows Hostinger's parking page.

- Preferred: connect `nurumarkets.com` (and `www`) to the **existing** Node.js website that serves `fxbothub.com`, as an
  additional/alias domain, so both names reach the same app.
- If hPanel only allows one domain per Node.js app: create a **new** Node.js website for `nurumarkets.com` from the same GitHub
  repository and branch (`main`), with the **same environment variables** as the existing one (copy them; do not generate new
  secrets — `AUTH_SECRET` must be identical or every signed-in user is signed out and signed links stop verifying). Leave the
  `fxbothub.com` website exactly as it is; it becomes the redirect-only site in step 4.
- Install the free SSL certificate for `nurumarkets.com` and `www.nurumarkets.com` (hPanel → Security → SSL) and wait until
  `https://nurumarkets.com` loads without a certificate warning.

### 2. Google sign-in (Google Cloud console — owner)

APIs & Services → Credentials → the OAuth client used by `AUTH_GOOGLE_ID`:
- **Authorized JavaScript origins**: add `https://nurumarkets.com`.
- **Authorized redirect URIs**: add `https://nurumarkets.com/api/auth/callback/google`.
- Keep the fxbothub.com entries until the move is finished (rollback).
- OAuth consent screen: app name **Nuru Markets**, add `nurumarkets.com` to authorized domains, update the home/privacy links.

### 3. Switch the primary URL (hPanel environment variables)

Back up the current values first (see "Backups"). Then on the website(s) serving the app:

| Variable | Value |
| --- | --- |
| `NEXT_PUBLIC_APP_URL` | `https://nurumarkets.com` |
| `NEXTAUTH_URL` | `https://nurumarkets.com` |

Redeploy. Then test on `https://nurumarkets.com` (checklist below). `fxbothub.com` still serves the site normally at this
point (with canonicals pointing to the new domain), so nothing is lost if a test fails.

### 4. Turn on the old-domain redirects

On the website that answers `fxbothub.com` (the same one, or the original one in the two-website setup):

| Variable | Value |
| --- | --- |
| `LEGACY_REDIRECT_HOSTS` | `fxbothub.com,www.fxbothub.com` |

In the two-website setup the old website also needs `NEXT_PUBLIC_APP_URL=https://nurumarkets.com` (the redirect target). Redeploy,
then check: `curl -sI https://fxbothub.com/calendar` → `301` with `location: https://nurumarkets.com/calendar`.

### 5. Search Console (owner)

1. Add a **Domain** property for `nurumarkets.com`, verify with the DNS **TXT** record (hPanel → Domains → nurumarkets.com → DNS).
2. Submit `https://nurumarkets.com/sitemap.xml`.
3. In the **old** `fxbothub.com` property (verify it first if it isn't), run **Settings → Change of address** to `nurumarkets.com`.
   Google only accepts this once the 301s from step 4 are live.
4. URL inspection → Request indexing for `/calendar`, `/mt5-expert-advisors`, `/mt4-expert-advisors`, `/marketplace`,
   `/developer-resources`, then `/`. Indexing is Google's decision and takes days to weeks; Search Console is the only proof.

Keep `fxbothub.com` registered and redirecting for at least a year (Google's guidance for a site move).

## Test checklist (on https://nurumarkets.com, before step 4)

HTTPS without warnings · www → apex · sign up · sign in (password) · sign in with Google · forgot password (email is only
sent once an email provider is configured — production currently has none) · marketplace browse, product page, free checkout ·
dashboard downloads · seller dashboard, create/edit listing, file upload · calendar · community post/comment · admin pages ·
phone layout · `/sitemap.xml` and `/robots.txt` list nurumarkets.com · a product page's `<link rel="canonical">`.

## Backups and rollback

- Before any environment change, copy the server's env file (never print it):
  `cp ~/domains/fxbothub.com/hbuilds/config/.env ~/backups/env-<date>.bak` (a copy made on 27 Nov 2026 is already there).
- Rollback = clear `LEGACY_REDIRECT_HOSTS`, set `NEXT_PUBLIC_APP_URL`/`NEXTAUTH_URL` back to `https://fxbothub.com`, redeploy. The
  database and files are never touched by the move, so there is nothing else to restore. Previous releases stay in
  `hbuilds/versions/`.
- The 301s are cached by browsers; after a rollback some visitors' browsers keep going to nurumarkets.com until their cache
  expires. Keep both domains serving the app during the first weeks so that's harmless.

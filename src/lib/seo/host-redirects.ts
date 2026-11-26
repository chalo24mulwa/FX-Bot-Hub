import { resolveSiteUrl } from "../site-url";

/**
 * Host-level permanent redirects, built from the environment when `next build` runs (imported by
 * next.config.ts, so this file must stay free of `@/` imports and anything server-only).
 *
 * - `www.<primary host>` always goes to the primary host (`NEXT_PUBLIC_APP_URL`).
 * - Every host in `LEGACY_REDIRECT_HOSTS` (comma-separated, e.g. "fxbothub.com,www.fxbothub.com")
 *   goes to the same path and query on the primary host. Empty = off, which is the rollback:
 *   clear the variable and redeploy, and the old domain serves the site again.
 *
 * Pages get a 301 (what search engines expect for a moved site). `/api/*` gets a 308 instead,
 * because a 301 lets clients turn a POST into a GET — an Expert Advisor calling
 * `/api/licenses/verify` on the old domain must keep working after the move.
 */
export type HostRedirect = {
  source: string;
  has: { type: "host"; value: string }[];
  destination: string;
} & ({ statusCode: 301; permanent?: undefined } | { permanent: true; statusCode?: undefined });

const HOSTNAME = /^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;

function escapeHost(host: string): string {
  return host.replace(/\./g, "\\.");
}

/** The comma-separated host list, lowercased and with anything that isn't a plain hostname dropped. */
export function parseHostList(value: string | undefined): string[] {
  if (!value) return [];
  const cleaned = value.trim().replace(/^(['"])(.*)\1$/, "$2");
  return [...new Set(cleaned.split(",").map((h) => h.trim().toLowerCase()).filter((h) => HOSTNAME.test(h)))];
}

export function hostRedirects(env: Record<string, string | undefined> = process.env): HostRedirect[] {
  const primary = new URL(resolveSiteUrl(env));
  const primaryHost = primary.hostname.toLowerCase();
  // Local development and previews (localhost, an IP) have no www twin or old domain to fold in.
  if (!HOSTNAME.test(primaryHost)) return [];

  const origin = `${primary.protocol}//${primary.host}`;
  const hosts = new Set<string>();
  if (!primaryHost.startsWith("www.")) hosts.add(`www.${primaryHost}`);
  for (const host of parseHostList(env.LEGACY_REDIRECT_HOSTS)) if (host !== primaryHost) hosts.add(host);

  return [...hosts].flatMap((host) => {
    const has = [{ type: "host" as const, value: escapeHost(host) }];
    return [
      { source: "/api/:path*", has, destination: `${origin}/api/:path*`, permanent: true as const },
      { source: "/:path*", has, destination: `${origin}/:path*`, statusCode: 301 as const },
    ];
  });
}

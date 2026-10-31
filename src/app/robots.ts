import type { MetadataRoute } from "next";
import { resolveSiteUrl } from "@/lib/site-url";

// Same defensive base URL as the root layout's metadataBase, so robots.txt, the sitemap
// and every page's canonical always agree on one host (https://fxbothub.com).
const siteUrl = resolveSiteUrl().replace(/\/$/, "");

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: "*",
        // The longest matching rule wins, so the image endpoints below stay crawlable even though /api is blocked: product
        // covers/screenshots, broker logos and VPS logos/covers are served from there, and without this their pages could not
        // show those images in image search or in link previews.
        allow: ["/", "/api/storage/public/", "/api/brokers/*/logo", "/api/vps/*/logo", "/api/vps/*/cover"],
        // Private areas and APIs. Auth pages are deliberately *not* blocked here: they
        // carry a noindex meta tag instead, which crawlers can only see if allowed in.
        disallow: ["/admin", "/seller", "/dashboard", "/api", "/cart", "/invoices"],
      },
    ],
    sitemap: `${siteUrl}/sitemap.xml`,
  };
}

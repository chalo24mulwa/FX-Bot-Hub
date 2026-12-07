import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";
import { AuthSessionProvider } from "@/components/providers/session-provider";
import { Header } from "@/components/layout/header";
import { ResponsiveTables } from "@/components/layout/responsive-tables";
import { ImpersonationBanner } from "@/components/admin/impersonation-banner";
import { Footer } from "@/components/layout/footer";
import { ReferralTracker } from "@/components/partnership/referral-tracker";
import { LiveChat } from "@/components/support/live-chat";
import { GetAppButton } from "@/components/support/get-app-button";
import { AppPushRegistration } from "@/components/support/app-push-registration";
import { resolveSiteUrl } from "@/lib/site-url";
import { DEFAULT_OG_IMAGE, HOME_TITLE, SEO_BRAND, SITE_DESCRIPTION, TITLE_SUFFIX } from "@/lib/seo/site";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

// Resolved defensively: a malformed env value must not fail the whole build (see site-url.ts).
const siteUrl = resolveSiteUrl();

// Pages set their own canonical via pageMetadata() — never put `alternates.canonical`
// here, or every page without its own would claim to be the homepage.
export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: { default: HOME_TITLE, template: `%s${TITLE_SUFFIX}` },
  description: SITE_DESCRIPTION,
  applicationName: SEO_BRAND,
  openGraph: {
    type: "website",
    siteName: SEO_BRAND,
    title: HOME_TITLE,
    description: SITE_DESCRIPTION,
    images: [DEFAULT_OG_IMAGE],
  },
  twitter: { card: "summary_large_image", images: [DEFAULT_OG_IMAGE.url] },
  // Search Console / Bing Webmaster ownership meta tags, only when configured (a Domain property verified by DNS needs neither).
  // See docs/SEO.md.
  ...(process.env.GOOGLE_SITE_VERIFICATION || process.env.BING_SITE_VERIFICATION
    ? {
        verification: {
          ...(process.env.GOOGLE_SITE_VERIFICATION ? { google: process.env.GOOGLE_SITE_VERIFICATION } : {}),
          ...(process.env.BING_SITE_VERIFICATION ? { other: { "msvalidate.01": process.env.BING_SITE_VERIFICATION } } : {}),
        },
      }
    : {}),
  // No site-wide `robots` here: pages are indexable by default, and an explicit
  // "index, follow" was also emitted on 404 pages next to Next's own "noindex".
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="flex min-h-full flex-col bg-white text-slate-900">
        <AuthSessionProvider>
          <ImpersonationBanner />
          <Header />
          {/* min-w-0: without it, a flex column's default min-width:auto lets a
              wide descendant (e.g. the calendar's day table) push this whole
              chain wider than the viewport instead of scrolling within its own
              overflow-x-auto container — a no-op for every page whose content
              already fits, since it only removes an implicit width floor. */}
          <div className="flex min-w-0 flex-1 flex-col">{children}</div>
          <Footer />
          <ReferralTracker />
          <ResponsiveTables />
          {/* tawk.to support chat, bottom-right; loaded late and kept off admin/seller/auth pages (see the component). */}
          <LiveChat />
          {/* "Get Our App", bottom-left (chat is bottom-right); links to /download. */}
          <GetAppButton />
          <AppPushRegistration />
        </AuthSessionProvider>
      </body>
    </html>
  );
}

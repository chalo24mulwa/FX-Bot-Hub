import type { Metadata } from "next";
import Link from "next/link";
import { LegalDocument, type LegalSection } from "@/components/legal/legal-document";
import { LEGAL_UPDATED } from "@/config/legal";
import { pageMetadata } from "@/lib/seo/site";

export const metadata: Metadata = pageMetadata({
  title: "Terms of Use",
  description: "The rules for using Nuru Markets — the forex tools marketplace, economic calendar, signals and community — on the web and in the Android and Windows apps.",
  path: "/terms",
});

const SECTIONS: LegalSection[] = [
  {
    id: "agreement",
    title: "Using Nuru Markets",
    blocks: [
      { p: "By using nurumarkets.com or the Nuru Markets apps for Android and Windows you agree to these terms. If you don't agree, please don't use them. You must be 18 or over and able to enter a binding agreement." },
    ],
  },
  {
    id: "not-advice",
    title: "Not financial advice",
    blocks: [
      { p: "Nuru Markets is a marketplace and information service. Nothing here — listings, ratings, quality signals, the calendar, news, signals, community posts or broker and VPS information — is investment, financial or trading advice or a recommendation to buy or sell anything. Trading foreign exchange and other leveraged products carries a high risk of loss, and past or back-tested results do not guarantee future results. Automated trading tools can lose money quickly. Test on a demo account and only risk what you can afford to lose. You are responsible for your own trading decisions." },
    ],
  },
  {
    id: "accounts",
    title: "Your account",
    blocks: [
      {
        ul: [
          "Give accurate information and keep your password safe; you are responsible for what happens under your account.",
          "One person, one account. Don't share or sell accounts or licence keys.",
          <>
            You can close your account at any time from <Link href="/dashboard/security#delete-account" className="text-emerald-700 hover:underline">Dashboard → Security</Link>; see our <Link href="/privacy" className="text-emerald-700 hover:underline">Privacy Policy</Link> for what is kept.
          </>,
          "We may suspend or close accounts that break these terms or put others at risk.",
        ],
      },
    ],
  },
  {
    id: "buying",
    title: "Buying and downloading",
    blocks: [
      {
        ul: [
          "Products are made and supported by independent sellers. A purchase gives you a personal licence to use the product, within its listing's terms and activation limit — not ownership of the software.",
          "Free products are issued through the same checkout so they appear in your orders and licences.",
          "Don't redistribute, resell or reverse-engineer products unless the seller's licence allows it.",
          "Refund requests apply to a whole order and are reviewed; a refund ends the licences or subscriptions on that order.",
          "Prices and payment options may differ between the website and the apps. In the Android app, paid items are only available on the website.",
        ],
      },
    ],
  },
  {
    id: "selling",
    title: "Selling and publishing",
    blocks: [
      {
        ul: [
          "Sellers are responsible for their listings, files and support, and for having the right to sell what they upload.",
          "Listings are reviewed before they go live and can be removed or suspended if they are misleading, unsafe or against the rules. Don't promise guaranteed profits or hide how a strategy works.",
          "We take a commission on sales; earnings are paid out through the payout process once they are settled.",
        ],
      },
    ],
  },
  {
    id: "conduct",
    title: "Community and conduct",
    blocks: [
      {
        ul: [
          "Be respectful. No harassment, hate, spam, scams, malware, or sharing other people's private information.",
          "Post only what you have the right to post. You keep ownership of your content and give us permission to display it on the service.",
          "Trading ideas are members' opinions, not advice. Moderators may hide content and restrict posting; restrictions in the community don't close your account.",
        ],
      },
    ],
  },
  {
    id: "service",
    title: "The service and third-party data",
    blocks: [
      { p: "Calendar, news and market data come from third-party providers and may be delayed, incomplete or wrong; don't rely on them alone for trading. We try to keep the service running but don't promise it will always be available or error-free. Links to brokers, VPS providers and other sites are not endorsements, and some may earn us a commission, which is labelled where it applies." },
    ],
  },
  {
    id: "liability",
    title: "Disclaimers and liability",
    blocks: [
      { p: "The service is provided “as is”. To the fullest extent the law allows, we are not liable for trading losses, lost profits, or indirect or consequential damages arising from using the service or any product bought through it, and our total liability for any claim is limited to the amount you paid us in the 12 months before it. Nothing in these terms limits rights you have under consumer law that can't be limited." },
    ],
  },
  {
    id: "changes",
    title: "Changes and contact",
    blocks: [
      { p: "We may update these terms; the date above shows the latest version, and continuing to use the service after a change means you accept it. For questions, use the live-chat bubble on any page." },
    ],
  },
];

export default function TermsPage() {
  return (
    <LegalDocument
      title="Terms of Use"
      updated={LEGAL_UPDATED}
      intro={<p>The short version: it&apos;s a marketplace and information service, not trading advice; be honest, be respectful, and keep your account and licences to yourself.</p>}
      sections={SECTIONS}
    />
  );
}

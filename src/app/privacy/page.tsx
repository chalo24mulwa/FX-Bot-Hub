import type { Metadata } from "next";
import Link from "next/link";
import { LegalDocument, type LegalSection } from "@/components/legal/legal-document";
import { LEGAL_UPDATED, SUPPORT_EMAIL } from "@/config/legal";
import { pageMetadata } from "@/lib/seo/site";

export const metadata: Metadata = pageMetadata({
  title: "Privacy Policy",
  description: "What personal information Nuru Markets collects on the website and in the Android and Windows apps, why, who it is shared with, and how to delete it.",
  path: "/privacy",
});

// Describes what the code actually does today. When a feature that touches personal data is added or removed
// (a new processor, a new cookie, a payment provider going live), update this page in the same change.
const SECTIONS: LegalSection[] = [
  {
    id: "who",
    title: "Who we are",
    blocks: [
      { p: "Nuru Markets (“we”, “us”) runs nurumarkets.com — a marketplace for forex Expert Advisors, indicators and trading tools, with an economic calendar, news, signals and a community — and the Nuru Markets apps for Android and Windows, which show the same website and use the same accounts. This policy covers all of them." },
    ],
  },
  {
    id: "collect",
    title: "What we collect",
    blocks: [
      {
        ul: [
          <>
            <strong>Account details:</strong> your name, email address and — if you sign up with email — a password, which we only keep as a one-way hash. If you sign in with Google we receive your name, email address, profile picture and whether Google has verified the address.
          </>,
          <>
            <strong>Profile information you add:</strong> display name, bio, location, website and social handle. Sellers can also add a payout email and business details.
          </>,
          <>
            <strong>Purchases and licences:</strong> orders, payments (status and provider reference — never card numbers, which we do not receive), licence keys, invoices, downloads of files you are entitled to, refunds, and — for sellers and partners — earnings, payouts and referral commissions.
          </>,
          <>
            <strong>Things you post or send:</strong> reviews, community posts, comments, images you upload, messages to sellers, favourites, alerts and notification preferences, calendar timezone and saved filters.
          </>,
          <>
            <strong>Usage and security:</strong> which products are viewed and what is searched for (without your IP address or browser details), sign-in and security events (for example repeated failed payments or licence activations), and short-lived counters used to limit abuse. Our hosting provider&apos;s server logs may include IP addresses.
          </>,
          <>
            <strong>In the apps:</strong> if you allow notifications, a push token that identifies your installed app to Google&apos;s Firebase Cloud Messaging service. The apps do not read your contacts, location, camera, microphone or files; downloads you start are saved by Android or Windows into your normal Downloads folder.
          </>,
          <>
            <strong>Live chat:</strong> if you use the chat bubble, your messages — and your name and email if you are signed in — go to our chat provider, tawk.to.
          </>,
        ],
      },
    ],
  },
  {
    id: "use",
    title: "How we use it",
    blocks: [
      {
        ul: [
          "To run your account, sign you in and keep you signed in on your device.",
          "To process orders, issue licences and let you download what you own, and to keep the financial records the law requires.",
          "To send the emails and notifications you ask for or that the service needs: password resets, order and licence updates, price changes on products you favourited, calendar and news alerts you subscribed to, and replies to your messages.",
          "To show community content, calculate rankings and ratings, and keep the site safe: detecting fraud, abuse and repeated failed attempts. We flag suspicious activity for a person to review; nothing is banned automatically for that alone.",
          "To understand which parts of the site are used so we can improve them.",
        ],
      },
      { p: "We do not sell your personal information, and we do not use it for third-party advertising." },
    ],
  },
  {
    id: "share",
    title: "Who we share it with",
    blocks: [
      { p: "Only the service providers we need to operate Nuru Markets, each handling data on our behalf:" },
      {
        ul: [
          "Hostinger — hosts the website and, for most files, stores uploads.",
          "Neon — hosts our database (the data centre is in the United States).",
          "Resend — sends our transactional emails (your email address and the message).",
          "Google — Google Sign-In when you choose it, and Firebase Cloud Messaging to deliver push notifications to the apps.",
          "tawk.to — live chat.",
          "Payment providers — once online payments are switched on, the provider you choose receives what it needs to take the payment. We never see your full card details.",
        ],
      },
      { p: "Other members see what you choose to publish: your display name, avatar, community posts, reviews and seller or provider profile. If a seller you buy from needs to help you, they can see that you own their product. We may also disclose information when the law requires it or to protect our users and service." },
    ],
  },
  {
    id: "cookies",
    title: "Cookies and local storage",
    blocks: [
      {
        ul: [
          "A sign-in cookie that keeps you signed in (secure, HTTP-only). In the apps, signing out ends it.",
          "Small preference cookies, for example your calendar timezone.",
          "Partnership referral cookies when you arrive through a partner link, so the right partner is credited if you register or buy.",
          "In the apps, a short-lived value in the app's local storage while Google sign-in hands you back from your browser.",
        ],
      },
      { p: "We do not use advertising cookies. Our chat provider may set its own cookies when the chat opens." },
    ],
  },
  {
    id: "retention",
    title: "How long we keep it",
    blocks: [
      {
        ul: [
          "Account and profile data: until you close your account.",
          "Orders, licences, invoices, payouts and ledger entries: kept, in anonymised form once your account is closed, for as long as accounting and legal obligations require.",
          "Notifications, favourites, alerts, carts and saved preferences: removed when you close your account.",
          "Community posts and reviews: stay visible as “Deleted member” after your account is closed; a moderator can remove content on request.",
          "Push tokens: removed when you sign out of the app, close your account, or Google reports the token as no longer valid.",
        ],
      },
    ],
  },
  {
    id: "rights",
    title: "Your choices and rights",
    blocks: [
      {
        ul: [
          "See and edit your profile in your dashboard, and change or reset your password at any time.",
          <>
            Close your account and delete your personal data yourself in <Link href="/dashboard/security#delete-account" className="text-emerald-700 hover:underline">Dashboard → Security</Link> (in the app: Account → Security). If you can&apos;t sign in, follow the steps on the <Link href="/account-deletion" className="text-emerald-700 hover:underline">account deletion page</Link>.
          </>,
          "Turn notifications off in your device settings or by signing out of the app; unsubscribe from alerts in your dashboard.",
          "Ask us what we hold about you, or to correct it. Depending on where you live you may also have the right to object to or restrict some processing and to complain to your data-protection authority.",
        ],
      },
    ],
  },
  {
    id: "security",
    title: "Security",
    blocks: [
      { p: "Connections use HTTPS. Passwords are stored only as salted hashes. Access to the admin area is limited by role and every sensitive action by staff is recorded. The apps contain no database credentials or private keys — they only talk to the same public website as a browser would. No system is perfectly secure, so please use a strong, unique password." },
    ],
  },
  {
    id: "children",
    title: "Children",
    blocks: [{ p: "Nuru Markets is for people aged 18 and over. We don't knowingly collect information from children; if you believe a child has registered, tell us and we will remove the account." }],
  },
  {
    id: "changes",
    title: "Changes to this policy",
    blocks: [{ p: "If we change how we handle personal information we will update this page and its date, and tell signed-in members when the change is significant." }],
  },
  {
    id: "contact",
    title: "Contact us",
    blocks: [
      {
        p: SUPPORT_EMAIL ? (
          <>
            Questions or requests about your information: <a href={`mailto:${SUPPORT_EMAIL}`} className="text-emerald-700 hover:underline">{SUPPORT_EMAIL}</a>, or use the live-chat bubble on any page.
          </>
        ) : (
          "Questions or requests about your information: use the live-chat bubble on any page of nurumarkets.com and we will reply."
        ),
      },
    ],
  },
];

export default function PrivacyPage() {
  return (
    <LegalDocument
      title="Privacy Policy"
      updated={LEGAL_UPDATED}
      intro={<p>We collect only what we need to run the marketplace, and we explain it here in plain language — for the website and for the Android and Windows apps.</p>}
      sections={SECTIONS}
    />
  );
}

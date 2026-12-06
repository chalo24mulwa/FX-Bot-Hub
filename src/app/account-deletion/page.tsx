import type { Metadata } from "next";
import Link from "next/link";
import { LegalDocument, type LegalSection } from "@/components/legal/legal-document";
import { LEGAL_UPDATED, SUPPORT_EMAIL } from "@/config/legal";
import { pageMetadata } from "@/lib/seo/site";

// This is the public web link Google Play asks for ("how do I delete my account and data?") — keep it in step with
// src/features/account/deletion-service.ts, which is what actually runs.
export const metadata: Metadata = pageMetadata({
  title: "Delete Your Account",
  description: "How to delete your Nuru Markets account and personal data, what is removed, and what is kept and why.",
  path: "/account-deletion",
});

const SECTIONS: LegalSection[] = [
  {
    id: "how",
    title: "How to delete your account",
    blocks: [
      {
        ul: [
          <>
            Sign in on <strong>nurumarkets.com</strong> or in the <strong>Nuru Markets app</strong>.
          </>,
          <>
            Open <Link href="/dashboard/security#delete-account" className="text-emerald-700 hover:underline">Dashboard → Security</Link> (in the app: Account → Security) and find <strong>Delete your account</strong>.
          </>,
          "Enter your password if your account has one, type DELETE, and confirm. You are signed out everywhere straight away.",
        ],
      },
      {
        p: SUPPORT_EMAIL ? (
          <>
            Can&apos;t sign in? Contact <a href={`mailto:${SUPPORT_EMAIL}`} className="text-emerald-700 hover:underline">{SUPPORT_EMAIL}</a> from the email address on the account, or use the live-chat bubble, and we&apos;ll close it for you after confirming it&apos;s yours.
          </>
        ) : (
          "Can't sign in? Use the live-chat bubble on any page of nurumarkets.com from the email address on the account, and we'll close it for you after confirming it's yours."
        ),
      },
    ],
  },
  {
    id: "removed",
    title: "What is deleted",
    blocks: [
      {
        ul: [
          "Your name, email address, password and profile picture.",
          "Your profile details (display name, bio, location, links) and public username.",
          "Your linked Google sign-in, saved sessions and password-reset tokens.",
          "Your favourites, alerts, notifications, shopping cart, saved calendar preferences and bookmarks.",
          "Your app push-notification tokens, and any active subscriptions are cancelled so you are not billed again.",
        ],
      },
    ],
  },
  {
    id: "kept",
    title: "What is kept, and why",
    blocks: [
      {
        ul: [
          "Orders, payments, licences, invoices, refunds and seller ledger entries — kept because accounting, tax and fraud-prevention rules require financial records. They stay attached to an anonymised “Deleted member” record that no longer contains your name or email.",
          "Audit and security logs of actions on the platform.",
          "Community posts, comments and reviews you wrote stay visible under “Deleted member”. Ask us if you want specific items removed.",
        ],
      },
    ],
  },
  {
    id: "before",
    title: "Before you delete",
    blocks: [
      {
        ul: [
          "Download the files you own — you won't be able to sign in to download them again.",
          "Sellers: unpublish your listings and withdraw any balance first; deletion is blocked while listings are live or earnings are unsettled.",
          "Partners: request payout of any pending commissions first.",
          "Deleting is permanent: the account can't be recovered, though you are welcome to register again later.",
        ],
      },
    ],
  },
];

export default function AccountDeletionPage() {
  return (
    <LegalDocument
      title="Delete Your Account"
      updated={LEGAL_UPDATED}
      intro={
        <p>
          You can close your Nuru Markets account and delete your personal data yourself, on the website or in the app. This page explains how, and what happens to your data. See also our{" "}
          <Link href="/privacy" className="text-emerald-700 hover:underline">
            Privacy Policy
          </Link>
          .
        </p>
      }
      sections={SECTIONS}
    />
  );
}

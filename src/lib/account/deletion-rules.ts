/**
 * Rules for a member closing their own account (Google Play and the privacy policy both require this to exist).
 *
 * The account is anonymised, never hard-deleted: every order, licence, invoice, ledger entry and audit record
 * references the user with `onDelete: Cascade`, so removing the row would erase financial history the site must keep.
 * Pure so the rules are unit-tested with no database.
 */

export interface DeletionFacts {
  role: string;
  /** Listings a buyer could still find or buy (published or waiting for review). */
  liveListings: number;
  /** Seller balance in cents (sum of the ledger) — money still owed to this person. */
  sellerBalanceCents: number;
  /** Payout requests not yet settled (pending / processing). */
  openPayouts: number;
  /** Partnership commissions still pending or approved (not paid, reversed or rejected). */
  unpaidPartnerCommissions: number;
}

export function deletionBlockers(facts: DeletionFacts): string[] {
  const reasons: string[] = [];
  if (facts.role !== "USER" && facts.role !== "SELLER" && facts.role !== "AUTHOR") {
    reasons.push("Staff accounts are closed by a Super Administrator, not from here. Contact the site owner.");
  }
  if (facts.liveListings > 0) {
    reasons.push(`You have ${facts.liveListings} live or in-review listing${facts.liveListings === 1 ? "" : "s"}. Unpublish or archive ${facts.liveListings === 1 ? "it" : "them"} first so buyers aren't left without support.`);
  }
  if (facts.sellerBalanceCents > 0 || facts.openPayouts > 0) {
    reasons.push("You have seller earnings or a payout that hasn't been settled. Withdraw your balance and wait for open payouts to complete first.");
  }
  if (facts.unpaidPartnerCommissions > 0) {
    reasons.push("You have Partnership commissions that haven't been paid out yet. Request a payout (or contact us) first so they aren't lost.");
  }
  return reasons;
}

/** What the person has to type to confirm — typed deliberately so a stray tap can never close an account. */
export const DELETE_CONFIRMATION_WORD = "DELETE";

export function anonymisedEmail(userId: string): string {
  // `.invalid` can never be registered, so it can't collide with or reach a real mailbox.
  return `deleted-${userId}@deleted.nurumarkets.invalid`;
}

export const DELETED_MEMBER_NAME = "Deleted member";

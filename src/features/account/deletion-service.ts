import { db } from "@/lib/db";
import { getSellerBalance } from "@/repositories/ledger-repository";
import { recordAuditLog } from "@/repositories/audit-log-repository";
import { anonymisedEmail, deletionBlockers, DELETED_MEMBER_NAME, type DeletionFacts } from "@/lib/account/deletion-rules";

/** What currently stands between this member and closing their account (empty = nothing). */
export async function getDeletionBlockers(userId: string): Promise<string[]> {
  const user = await db.user.findUnique({ where: { id: userId }, select: { role: true } });
  if (!user) return ["This account no longer exists."];

  const [liveListings, sellerBalanceCents, openPayouts, unpaidPartnerCommissions] = await Promise.all([
    db.product.count({ where: { sellerId: userId, status: { in: ["PUBLISHED", "PENDING_REVIEW", "UNDER_REVIEW"] } } }),
    getSellerBalance(userId),
    db.payout.count({ where: { sellerId: userId, status: { in: ["PENDING", "PROCESSING"] } } }),
    db.partnerCommission.count({ where: { beneficiary: { userId }, status: { in: ["PENDING", "APPROVED"] } } }),
  ]);
  const facts: DeletionFacts = { role: user.role, liveListings, sellerBalanceCents, openPayouts, unpaidPartnerCommissions };
  return deletionBlockers(facts);
}

/**
 * Closes the member's own account. Anonymises rather than deletes (orders, licences, invoices and the ledger hang off
 * the user row and must be kept), removes everything personal that isn't needed for those records, ends recurring
 * billing, and blocks the account from ever signing in again. Callers must have verified who is asking.
 */
export async function closeOwnAccount(userId: string): Promise<{ ok: true } | { ok: false; reasons: string[] }> {
  const reasons = await getDeletionBlockers(userId);
  if (reasons.length > 0) return { ok: false, reasons };

  const now = new Date();
  await db.$transaction(async (tx) => {
    await tx.user.update({
      where: { id: userId },
      data: {
        name: DELETED_MEMBER_NAME,
        email: anonymisedEmail(userId),
        emailVerified: null,
        image: null,
        password: null,
        mustChangePassword: false,
        // Same mechanism as an admin suspension: the next role-refresh ends any open session, and sign-in is refused.
        bannedAt: now,
      },
    });
    await tx.profile.updateMany({
      where: { userId },
      data: { displayName: DELETED_MEMBER_NAME, bio: null, avatarUrl: null, location: null, websiteUrl: null, twitterHandle: null, username: null },
    });
    await tx.sellerProfile.updateMany({ where: { userId }, data: { payoutEmail: null } });
    // Sign-in methods and personal state that nothing financial depends on.
    await tx.account.deleteMany({ where: { userId } });
    await tx.session.deleteMany({ where: { userId } });
    await tx.passwordResetToken.deleteMany({ where: { userId } });
    await tx.notification.deleteMany({ where: { userId } });
    await tx.favorite.deleteMany({ where: { userId } });
    await tx.cart.deleteMany({ where: { userId } });
    await tx.alert.deleteMany({ where: { userId } });
    await tx.calendarPreference.deleteMany({ where: { userId } });
    await tx.communityBookmark.deleteMany({ where: { userId } });
    await tx.communityPostFollow.deleteMany({ where: { userId } });
    // Stop recurring billing; access they already paid for is moot once the account is closed.
    const live = { in: ["TRIAL", "ACTIVE", "PAST_DUE", "PAUSED"] as ("TRIAL" | "ACTIVE" | "PAST_DUE" | "PAUSED")[] };
    await tx.subscription.updateMany({ where: { userId, status: live }, data: { status: "CANCELED", cancelAtPeriodEnd: false } });
    await tx.signalSubscription.updateMany({ where: { userId, status: live }, data: { status: "CANCELED", cancelAtPeriodEnd: false } });
    await tx.pushDevice.deleteMany({ where: { userId } });
  });

  await recordAuditLog({ actorId: userId, action: "account.self_delete", entityType: "User", entityId: userId }).catch(() => undefined);
  return { ok: true };
}

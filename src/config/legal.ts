/** Dates and contact details shown on the legal pages (/privacy, /terms, /account-deletion). */
export const LEGAL_UPDATED = "6 December 2026";

/**
 * Public support mailbox, shown on the legal pages when set (NEXT_PUBLIC_SUPPORT_EMAIL). Left unset the pages point to the
 * live chat instead — never invent an address that nobody reads.
 */
export const SUPPORT_EMAIL = process.env.NEXT_PUBLIC_SUPPORT_EMAIL?.trim() || null;

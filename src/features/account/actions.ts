"use server";

import bcrypt from "bcryptjs";
import { requireSession } from "@/lib/authorization";
import { db } from "@/lib/db";
import { checkRateLimit } from "@/lib/security/rate-limit";
import { DELETE_CONFIRMATION_WORD } from "@/lib/account/deletion-rules";
import { closeOwnAccount } from "./deletion-service";

export type DeleteAccountResult = { ok: true } | { ok: false; error: string; reasons?: string[] };

/**
 * Self-service account closure (also the in-app route Google Play requires). Re-checks who is asking on the server:
 * the typed confirmation word always, and the current password when the account has one. Returns a result instead
 * of throwing — a thrown server-action error reaches the browser as a generic message in production.
 */
export async function deleteOwnAccountAction(input: { confirmation: string; password?: string }): Promise<DeleteAccountResult> {
  const session = await requireSession(); // refuses while an administrator is "viewing as" this member
  await checkRateLimit(session.user.id, { bucket: "account:delete", limit: 5, windowSeconds: 600 });

  if (input.confirmation?.trim() !== DELETE_CONFIRMATION_WORD) {
    return { ok: false, error: `Type ${DELETE_CONFIRMATION_WORD} to confirm.` };
  }
  const user = await db.user.findUnique({ where: { id: session.user.id }, select: { password: true } });
  if (user?.password) {
    if (!input.password || !(await bcrypt.compare(input.password, user.password))) {
      return { ok: false, error: "That password is incorrect." };
    }
  }

  const result = await closeOwnAccount(session.user.id);
  if (!result.ok) return { ok: false, error: "Your account can't be closed yet.", reasons: result.reasons };
  return { ok: true };
}

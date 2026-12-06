"use client";

import { useState, useTransition } from "react";
import { signOut } from "next-auth/react";
import { PasswordInput } from "@/components/ui/password-input";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { deleteOwnAccountAction } from "@/features/account/actions";

export function DeleteAccountForm({ hasPassword, blockers }: { hasPassword: boolean; blockers: string[] }) {
  const [confirmation, setConfirmation] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [reasons, setReasons] = useState<string[]>(blockers);
  const [isPending, startTransition] = useTransition();

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    startTransition(async () => {
      try {
        const result = await deleteOwnAccountAction({ confirmation, password: hasPassword ? password : undefined });
        if (result.ok) {
          await signOut({ callbackUrl: "/?account=closed" });
          return;
        }
        setError(result.error);
        if (result.reasons) setReasons(result.reasons);
      } catch {
        setError("Something went wrong. Please try again.");
      }
    });
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-4 rounded-2xl border border-red-200 bg-white p-6 shadow-sm" aria-labelledby="delete-account-heading">
      <div>
        <h2 id="delete-account-heading" className="text-lg font-semibold text-red-700">
          Delete your account
        </h2>
        <p className="mt-1 text-sm text-slate-600">
          This closes your account and signs you out everywhere. Your name, email, profile, favourites, alerts and notifications are removed. Orders, licences,
          invoices and earnings are kept (anonymised) because the law and our payment records require it, and your community posts stay visible as “Deleted member”.
          This can&apos;t be undone.
        </p>
      </div>

      {reasons.length > 0 && (
        <ul role="status" className="list-disc space-y-1 rounded-md bg-amber-50 p-3 pl-7 text-sm text-amber-900">
          {reasons.map((r) => (
            <li key={r}>{r}</li>
          ))}
        </ul>
      )}

      <fieldset disabled={reasons.length > 0 || isPending} className="flex flex-col gap-4 disabled:opacity-60">
        {hasPassword && (
          <div className="flex flex-col gap-1.5">
            <label htmlFor="delete-account-password" className="text-sm font-medium text-slate-700">
              Your password
            </label>
            <PasswordInput id="delete-account-password" value={password} onChange={(e) => setPassword(e.target.value)} required autoComplete="current-password" />
          </div>
        )}
        <div className="flex flex-col gap-1.5">
          <label htmlFor="delete-account-confirm" className="text-sm font-medium text-slate-700">
            Type DELETE to confirm
          </label>
          <Input id="delete-account-confirm" value={confirmation} onChange={(e) => setConfirmation(e.target.value)} autoComplete="off" required />
        </div>
        {error && (
          <p role="alert" className="text-sm text-red-700">
            {error}
          </p>
        )}
        <Button type="submit" className="bg-red-600 text-white hover:bg-red-700" disabled={confirmation.trim() !== "DELETE" || isPending}>
          {isPending ? "Deleting…" : "Delete my account"}
        </Button>
      </fieldset>
    </form>
  );
}

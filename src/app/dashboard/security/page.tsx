import { auth } from "@/lib/auth";
import { db } from "@/lib/db";
import { ChangePasswordForm } from "@/components/auth/change-password-form";
import { DeleteAccountForm } from "@/components/auth/delete-account-form";
import { getDeletionBlockers } from "@/features/account/deletion-service";

export const dynamic = "force-dynamic";

export default async function SecurityPage({ searchParams }: { searchParams: Promise<{ change?: string }> }) {
  const { change } = await searchParams;
  const session = await auth();
  const [user, blockers] = await Promise.all([
    db.user.findUnique({ where: { id: session!.user.id }, select: { password: true } }),
    getDeletionBlockers(session!.user.id),
  ]);

  return (
    <div>
      <h1 className="text-2xl font-semibold text-slate-900">Security</h1>
      <p className="mt-1 text-sm text-slate-500">Manage your account password, or close your account.</p>
      {change === "required" && (
        <p role="alert" className="mt-4 max-w-md rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
          This account was set up with a temporary password. Choose your own password below — the admin area stays closed until you do.
        </p>
      )}

      <div className="mt-6 max-w-md">
        {user?.password ? (
          <ChangePasswordForm />
        ) : (
          <p className="rounded-2xl border border-slate-200 bg-white p-6 text-sm text-slate-500 shadow-sm">
            You sign in with Google, so there&apos;s no password on this account to change.
          </p>
        )}
      </div>

      <div className="mt-10 max-w-xl" id="delete-account">
        <DeleteAccountForm hasPassword={Boolean(user?.password)} blockers={blockers} />
      </div>
    </div>
  );
}

import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { env } from "@/lib/env";
import { createHandoffCode, isValidChallenge } from "@/lib/security/app-handoff";
import { OpenAppLink } from "@/components/auth/open-app-link";

// Second half of the apps' Google sign-in (see /auth/app-google): the person is now signed in here, in the
// system browser, so mint the short-lived code and hand it back to the app through its deep link.
export const dynamic = "force-dynamic";

export default async function AppCompletePage({ searchParams }: { searchParams: Promise<{ c?: string }> }) {
  const { c } = await searchParams;
  if (!isValidChallenge(c)) redirect("/auth/sign-in");

  const session = await auth();
  if (!session?.user?.id) redirect("/auth/sign-in");
  // An administrator "viewing as" a member must never be able to mint that member's app sign-in.
  if (session.user.impersonation) redirect("/dashboard");

  const code = createHandoffCode(env.AUTH_SECRET, { userId: session.user.id, challenge: c });
  return (
    <main className="mx-auto flex min-h-[60vh] max-w-md flex-1 flex-col items-center justify-center px-4 text-center">
      <h1 className="text-xl font-semibold text-slate-900">You&apos;re signed in</h1>
      <p className="mt-2 text-sm text-slate-600">Returning you to the Nuru Markets app…</p>
      <OpenAppLink href={`nurumarkets://auth-return?code=${encodeURIComponent(code)}`} />
    </main>
  );
}

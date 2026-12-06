import { AppGoogleStart } from "@/components/auth/app-google-start";
import { isGoogleAuthConfigured } from "@/lib/auth-config";
import { isValidChallenge } from "@/lib/security/app-handoff";

// Opened in the *system browser* by the Android/Windows apps (never inside their WebView, where Google refuses OAuth).
export const dynamic = "force-dynamic";

export default async function AppGoogleSignInPage({ searchParams }: { searchParams: Promise<{ c?: string }> }) {
  const { c } = await searchParams;
  return (
    <main className="mx-auto flex min-h-[60vh] max-w-md flex-1 flex-col items-center justify-center px-4 text-center">
      {isValidChallenge(c) ? (
        <AppGoogleStart challenge={c} googleEnabled={isGoogleAuthConfigured()} />
      ) : (
        <>
          <h1 className="text-xl font-semibold text-slate-900">This sign-in link isn&apos;t valid</h1>
          <p className="mt-2 text-sm text-slate-600">Go back to the Nuru Markets app and tap “Continue with Google” again.</p>
        </>
      )}
    </main>
  );
}

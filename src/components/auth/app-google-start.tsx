"use client";

import { useEffect, useState } from "react";
import { signIn } from "next-auth/react";

/** Starts the normal Google sign-in in the system browser and lands on /auth/app-complete afterwards. */
export function AppGoogleStart({ challenge, googleEnabled }: { challenge: string; googleEnabled: boolean }) {
  const [started, setStarted] = useState(false);

  useEffect(() => {
    if (!googleEnabled || started) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- a one-shot guard so a re-render can't start the redirect twice
    setStarted(true);
    void signIn("google", { callbackUrl: `/auth/app-complete?c=${challenge}` });
  }, [challenge, googleEnabled, started]);

  if (!googleEnabled) {
    return (
      <>
        <h1 className="text-xl font-semibold text-slate-900">Google sign-in isn&apos;t switched on</h1>
        <p className="mt-2 text-sm text-slate-600">Go back to the app and sign in with your email and password.</p>
      </>
    );
  }
  return (
    <>
      <h1 className="text-xl font-semibold text-slate-900">Opening Google…</h1>
      <p className="mt-2 text-sm text-slate-600">You&apos;ll be returned to the Nuru Markets app when you&apos;re done.</p>
    </>
  );
}

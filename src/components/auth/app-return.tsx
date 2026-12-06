"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { signIn } from "next-auth/react";
import { takeStoredVerifier } from "@/components/auth/app-handoff-client";

export function AppReturn({ code }: { code: string }) {
  const [failed, setFailed] = useState(false);
  const ran = useRef(false);

  useEffect(() => {
    if (ran.current) return; // the verifier is single-use — never redeem twice
    ran.current = true;
    const stored = takeStoredVerifier();
    if (!code || !stored) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- outcome of a one-shot async redemption
      setFailed(true);
      return;
    }
    void signIn("app-google", { code, verifier: stored.verifier, redirect: false }).then((result) => {
      if (!result || result.error) setFailed(true);
      else window.location.replace(stored.next);
    });
  }, [code]);

  if (failed) {
    return (
      <main className="mx-auto flex min-h-[60vh] max-w-md flex-1 flex-col items-center justify-center px-4 text-center">
        <h1 className="text-xl font-semibold text-slate-900">We couldn&apos;t finish signing you in</h1>
        <p className="mt-2 text-sm text-slate-600">The sign-in link expired or was already used. Please try “Continue with Google” again.</p>
        <Link href="/auth/sign-in" className="mt-6 inline-flex h-11 items-center rounded-md bg-emerald-600 px-6 text-base font-semibold text-white">
          Back to sign in
        </Link>
      </main>
    );
  }
  return (
    <main className="mx-auto flex min-h-[60vh] max-w-md flex-1 flex-col items-center justify-center px-4 text-center">
      <h1 className="text-xl font-semibold text-slate-900">Signing you in…</h1>
    </main>
  );
}

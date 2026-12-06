"use client";

import { useEffect } from "react";

/** Tries the app's deep link straight away; the button is the fallback for browsers that need a tap to leave the page. */
export function OpenAppLink({ href }: { href: string }) {
  useEffect(() => {
    window.location.href = href;
  }, [href]);

  return (
    <a
      href={href}
      className="mt-6 inline-flex h-11 items-center rounded-md bg-emerald-600 px-6 text-base font-semibold text-white hover:bg-emerald-700"
    >
      Open Nuru Markets
    </a>
  );
}

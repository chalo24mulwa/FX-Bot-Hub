"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Download, RefreshCw } from "lucide-react";
import { appPlatformFromUserAgent } from "@/lib/apps/user-agent";
import { getAppButtonMode } from "@/lib/apps/get-app-button";
import { OVERLAY_EVENT, type OverlayEventDetail } from "@/lib/support/live-chat";

/**
 * Floating "Get Our App" button, bottom-left of every public page (the tawk.to chat bubble owns bottom-right). It only links to
 * /download; there is no file behind the button itself. See `getAppButtonMode` for where it is hidden or reworded:
 *   - not on /admin or printable invoices, and out of the way while a full-height panel is open (the calendar's phone filter);
 *   - not inside the Android app (it's already installed, and Google Play's rules rule out in-app links to sideloaded APKs);
 *   - inside the Windows app it becomes "App updates" — a link to the same page, never to the installer.
 */
const subscribeNever = () => () => {};
const readInApp = () => appPlatformFromUserAgent(navigator.userAgent);
const readInAppOnServer = (): null => null;

export function GetAppButton() {
  const pathname = usePathname();
  const [overlayOpen, setOverlayOpen] = useState(false);
  // The user agent never changes, so it is read once per client render with no effect/state round trip; the server render has none.
  const inApp = useSyncExternalStore(subscribeNever, readInApp, readInAppOnServer);

  useEffect(() => {
    const onOverlay = (e: Event) => setOverlayOpen(Boolean((e as CustomEvent<OverlayEventDetail>).detail?.open));
    window.addEventListener(OVERLAY_EVENT, onOverlay);
    return () => window.removeEventListener(OVERLAY_EVENT, onOverlay);
  }, []);

  const mode = getAppButtonMode({ pathname, inApp, overlayOpen });
  if (mode === "hidden") return null;
  const updates = mode === "updates";
  const Icon = updates ? RefreshCw : Download;

  return (
    <Link
      href="/download"
      aria-label={updates ? "Nuru Markets app updates" : "Get the Nuru Markets app"}
      data-get-app-button={mode}
      className="fixed bottom-[max(1rem,env(safe-area-inset-bottom))] left-[max(1rem,env(safe-area-inset-left))] z-40 inline-flex min-h-11 items-center gap-2 rounded-full bg-emerald-600 py-2 pl-2 pr-4 text-sm font-semibold text-white shadow-lg shadow-emerald-900/25 ring-1 ring-emerald-700/40 transition-colors hover:bg-emerald-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-300 focus-visible:ring-offset-2 print:hidden max-sm:py-1.5 max-sm:pr-3.5"
    >
      <span aria-hidden="true" className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white text-emerald-700">
        <Icon className="h-4 w-4" strokeWidth={2.5} />
      </span>
      <span className="leading-tight">
        {updates ? (
          "App updates"
        ) : (
          <>
            Get Our App
            <span className="hidden text-[11px] font-medium text-emerald-100 sm:block">Nuru Markets for Android &amp; Windows</span>
          </>
        )}
      </span>
    </Link>
  );
}

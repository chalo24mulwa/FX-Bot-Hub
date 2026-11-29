"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { useSession } from "next-auth/react";
import {
  OVERLAY_EVENT,
  TAWK_PROPERTY_ID,
  TAWK_WIDGET_ID,
  chatAllowedOn,
  chatVisible,
  liveChatConfigured,
  tawkScriptUrl,
  type OverlayEventDetail,
} from "@/lib/support/live-chat";

// The tawk.to live-chat bubble (bottom-right). Visitors chat on the site; the owner answers from the tawk.to phone app.
//
// * Loaded late on purpose: after the browser is idle (or the visitor's first scroll/tap/keypress), so it never competes
//   with the page itself — the homepage's first paint and the hero chart are unaffected.
// * Never loaded on /admin, /seller, /auth or /invoices, and hidden there (and while an administrator is "viewing as" a
//   member, and while the calendar's phone filter drawer is open) when the visitor navigates in after it has loaded.
// * Signed-in visitors are introduced by display name and email only, so the owner knows who is writing. Nothing else
//   about the account is sent.

interface TawkApi {
  visitor?: { name?: string; email?: string };
  onLoad?: () => void;
  hideWidget?: () => void;
  showWidget?: () => void;
  setAttributes?: (attrs: Record<string, string>, cb?: (error?: unknown) => void) => void;
  customStyle?: unknown;
}

declare global {
  interface Window {
    Tawk_API?: TawkApi;
    Tawk_LoadStart?: Date;
  }
}

const IDLE_TIMEOUT_MS = 4000;

export function LiveChat() {
  const pathname = usePathname();
  const { data: session } = useSession();
  const impersonating = Boolean(session?.user?.impersonation);
  const [overlayOpen, setOverlayOpen] = useState(false);
  const [ready, setReady] = useState(false); // tawk.to finished loading (its hide/show API exists)
  const requested = useRef(false);
  const introduced = useRef<string | null>(null);

  const configured = liveChatConfigured(TAWK_PROPERTY_ID, TAWK_WIDGET_ID);
  const visible = configured && chatVisible({ pathname, impersonating, overlayOpen });
  const name = session?.user?.name ?? undefined;
  const email = session?.user?.email ?? undefined;

  // Full-height panels announce themselves (see OVERLAY_EVENT).
  useEffect(() => {
    const onOverlay = (e: Event) => setOverlayOpen(Boolean((e as CustomEvent<OverlayEventDetail>).detail?.open));
    window.addEventListener(OVERLAY_EVENT, onOverlay);
    return () => window.removeEventListener(OVERLAY_EVENT, onOverlay);
  }, []);

  // Load once, late, and only from a page where chat belongs.
  useEffect(() => {
    if (!configured || requested.current || !chatAllowedOn(pathname) || impersonating) return;

    let cancelled = false;
    const load = () => {
      if (cancelled || requested.current) return;
      requested.current = true;
      cleanup();
      const api: TawkApi = (window.Tawk_API = window.Tawk_API || {});
      window.Tawk_LoadStart = new Date();
      if (name || email) api.visitor = { ...(name ? { name } : {}), ...(email ? { email } : {}) };
      const previousOnLoad = api.onLoad;
      api.onLoad = () => {
        previousOnLoad?.();
        setReady(true);
      };
      const script = document.createElement("script");
      script.async = true;
      script.src = tawkScriptUrl(TAWK_PROPERTY_ID, TAWK_WIDGET_ID);
      script.charset = "UTF-8";
      script.setAttribute("crossorigin", "*");
      document.body.appendChild(script);
    };

    const events = ["pointerdown", "keydown", "scroll", "touchstart"] as const;
    for (const e of events) window.addEventListener(e, load, { once: true, passive: true });
    const idle = typeof window.requestIdleCallback === "function"
      ? window.requestIdleCallback(load, { timeout: IDLE_TIMEOUT_MS })
      : window.setTimeout(load, IDLE_TIMEOUT_MS);
    function cleanup() {
      for (const e of events) window.removeEventListener(e, load);
      if (typeof window.cancelIdleCallback === "function") window.cancelIdleCallback(idle as number);
      else window.clearTimeout(idle as number);
    }
    return () => {
      cancelled = true;
      cleanup();
    };
    // name/email are read at load time; later changes go through setAttributes below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [configured, pathname, impersonating]);

  // Show/hide as the visitor moves between pages, opens a drawer, or an administrator starts/ends "view as".
  useEffect(() => {
    if (!ready) return;
    const api = window.Tawk_API;
    if (visible) api?.showWidget?.();
    else api?.hideWidget?.();
  }, [ready, visible]);

  // Someone who signs in after the chat loaded is introduced too (once per account).
  useEffect(() => {
    if (!ready || !email || introduced.current === email || impersonating) return;
    introduced.current = email;
    window.Tawk_API?.setAttributes?.({ ...(name ? { name } : {}), email }, () => undefined);
  }, [ready, name, email, impersonating]);

  return null;
}

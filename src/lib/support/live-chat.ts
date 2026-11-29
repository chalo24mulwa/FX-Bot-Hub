// Live chat (tawk.to) — the pure rules, shared by the widget component and its tests. No imports: safe in the browser.
//
// The ids come from the owner's tawk.to embed code (Administration → Chat Widget). They are public by nature (they appear in
// every page that loads the widget), so they live here as defaults; NEXT_PUBLIC_TAWK_PROPERTY_ID / NEXT_PUBLIC_TAWK_WIDGET_ID
// override them, and setting either to an empty string turns the chat off (the end-to-end suite does this — see
// playwright.config.ts — so tests never load a third-party script). Both are inlined at build time: a change needs a redeploy.

const DEFAULT_PROPERTY_ID = "6b0c3093551c593d05c2af0d";
const DEFAULT_WIDGET_ID = "1k8jprh0i";

export const TAWK_PROPERTY_ID = process.env.NEXT_PUBLIC_TAWK_PROPERTY_ID ?? DEFAULT_PROPERTY_ID;
export const TAWK_WIDGET_ID = process.env.NEXT_PUBLIC_TAWK_WIDGET_ID ?? DEFAULT_WIDGET_ID;

const ID_PATTERN = /^[A-Za-z0-9]{4,40}$/;

/** Both ids present and plausible (letters/digits only — they end up in a script URL). */
export function liveChatConfigured(propertyId: string | undefined, widgetId: string | undefined): boolean {
  return Boolean(propertyId && widgetId && ID_PATTERN.test(propertyId) && ID_PATTERN.test(widgetId));
}

export function tawkScriptUrl(propertyId: string, widgetId: string): string {
  return `https://embed.tawk.to/${propertyId}/${widgetId}`;
}

/** Areas where a support bubble doesn't belong: staff/seller back offices, sign-in flows, printable invoices. */
const HIDDEN_PREFIXES = ["/admin", "/seller", "/auth", "/invoices"];

export function chatAllowedOn(pathname: string | null | undefined): boolean {
  if (!pathname) return true;
  return !HIDDEN_PREFIXES.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}

/**
 * Whether the bubble should be visible right now: allowed on this page, not while an administrator is viewing the site as a
 * member (they'd be chatting as that member), and not while a full-height panel (the calendar's filter drawer on phones) is
 * open, because the bubble sits over its bottom button.
 */
export function chatVisible(input: { pathname: string | null | undefined; impersonating: boolean; overlayOpen: boolean }): boolean {
  return chatAllowedOn(input.pathname) && !input.impersonating && !input.overlayOpen;
}

/** Window event a full-screen panel dispatches when it opens/closes, so the chat bubble gets out of its way. */
export const OVERLAY_EVENT = "nuru:overlay";
export type OverlayEventDetail = { open: boolean };

"use client";

// Browser side of the Android/Windows apps' Google sign-in handoff (server half: src/lib/security/app-handoff.ts).
// Inside the app's WebView Google refuses OAuth, so the button starts the flow in the system browser instead, and
// /auth/app-return redeems the code that comes back through the nurumarkets:// deep link.

const STORAGE_KEY = "nuru:app-verifier";
/** The verifier is only useful for the length of the code's own lifetime plus the time to switch apps. */
const VERIFIER_MAX_AGE_MS = 10 * 60 * 1000;

/** The shells append "NuruMarketsApp/<version> (<platform>)" to the WebView's user agent. */
export function isNuruApp(): boolean {
  return typeof navigator !== "undefined" && /NuruMarketsApp\//.test(navigator.userAgent);
}

function base64url(bytes: Uint8Array): string {
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** Remembers a fresh verifier, then sends the person to the page the app opens in the system browser. */
export async function beginAppGoogleSignIn(next?: string): Promise<void> {
  const verifier = base64url(crypto.getRandomValues(new Uint8Array(32)));
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
  const challenge = base64url(new Uint8Array(digest));
  localStorage.setItem(STORAGE_KEY, JSON.stringify({ verifier, next: next ?? "/marketplace", at: Date.now() }));
  window.location.assign(`/auth/app-google?c=${challenge}`);
}

/** Reads and clears the stored verifier (single use); null when absent or stale. */
export function takeStoredVerifier(): { verifier: string; next: string } | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    localStorage.removeItem(STORAGE_KEY);
    if (!raw) return null;
    const data = JSON.parse(raw) as { verifier?: unknown; next?: unknown; at?: unknown };
    if (typeof data.verifier !== "string" || typeof data.at !== "number" || Date.now() - data.at > VERIFIER_MAX_AGE_MS) return null;
    const next = typeof data.next === "string" && data.next.startsWith("/") && !data.next.startsWith("//") && !data.next.includes("\\") ? data.next : "/marketplace";
    return { verifier: data.verifier, next };
  } catch {
    return null;
  }
}

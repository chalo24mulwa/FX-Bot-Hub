/**
 * The Android and Windows apps are thin shells around this site; each appends a marker to its WebView's user agent:
 *   Android: "NuruMarketsApp/1.0 (Android)"      Windows: "NuruMarketsApp/1.0 (Windows)"
 * (capacitor.config.json `android.appendUserAgent`; the Tauri window's user-agent). Pure so it is unit-tested.
 */
export function appPlatformFromUserAgent(userAgent: string | null | undefined): "android" | "windows" | null {
  if (!userAgent) return null;
  const match = /NuruMarketsApp\/[\w.-]+ \((Android|Windows)\)/.exec(userAgent);
  if (!match) return null;
  return match[1] === "Android" ? "android" : "windows";
}

/**
 * Google Play requires digital goods bought inside an Android app to use Google Play Billing, and forbids steering people
 * to another payment method from inside it. So in the Android app paid products are not purchasable (free ones still are):
 * the page says where paid items are available, with no button or link. The Windows app and the website keep the normal flow.
 */
export function canPurchaseInApp(platform: "android" | "windows" | null): boolean {
  return platform !== "android";
}

/** The app version from the marker ("NuruMarketsApp/1.0.3 (Windows)" -> "1.0.3"), or null outside the apps. */
export function appVersionFromUserAgent(userAgent: string | null | undefined): string | null {
  if (!userAgent) return null;
  return /NuruMarketsApp\/([\w.-]+) \((?:Android|Windows)\)/.exec(userAgent)?.[1] ?? null;
}

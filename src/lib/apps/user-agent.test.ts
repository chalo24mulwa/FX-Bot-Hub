import { describe, expect, it } from "vitest";
import { appPlatformFromUserAgent, canPurchaseInApp } from "./user-agent";

describe("app user agent", () => {
  const androidWebView = "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/126.0 Mobile Safari/537.36 NuruMarketsApp/1.0 (Android)";
  it("recognises the Android app", () => {
    expect(appPlatformFromUserAgent(androidWebView)).toBe("android");
  });
  it("recognises the Windows app", () => {
    expect(appPlatformFromUserAgent("Mozilla/5.0 (Windows NT 10.0) Edg/126 NuruMarketsApp/1.2.3 (Windows)")).toBe("windows");
  });
  it("ignores ordinary browsers and missing agents", () => {
    expect(appPlatformFromUserAgent("Mozilla/5.0 (Linux; Android 14) Chrome/126.0 Mobile Safari/537.36")).toBeNull();
    expect(appPlatformFromUserAgent(null)).toBeNull();
    expect(appPlatformFromUserAgent("NuruMarketsApp/1.0 (iOS)")).toBeNull();
  });
  it("only the Android app is barred from buying inside the app", () => {
    expect(canPurchaseInApp("android")).toBe(false);
    expect(canPurchaseInApp("windows")).toBe(true);
    expect(canPurchaseInApp(null)).toBe(true);
  });
});

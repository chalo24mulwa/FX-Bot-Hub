import { describe, expect, it } from "vitest";
import { chatAllowedOn, chatVisible, liveChatConfigured, tawkScriptUrl } from "./live-chat";

describe("liveChatConfigured", () => {
  it("needs both ids, letters and digits only", () => {
    expect(liveChatConfigured("6b0c3093551c593d05c2af0d", "1k8jprh0i")).toBe(true);
    expect(liveChatConfigured("", "1k8jprh0i")).toBe(false); // the end-to-end build switches chat off this way
    expect(liveChatConfigured("6b0c3093551c593d05c2af0d", undefined)).toBe(false);
    expect(liveChatConfigured("6b0c/../evil", "1k8jprh0i")).toBe(false);
    expect(liveChatConfigured("abc", "1k8jprh0i")).toBe(false);
  });

  it("builds the embed URL from the ids", () => {
    expect(tawkScriptUrl("6b0c3093551c593d05c2af0d", "1k8jprh0i")).toBe("https://embed.tawk.to/6b0c3093551c593d05c2af0d/1k8jprh0i");
  });
});

describe("where the chat appears", () => {
  it("public pages yes; admin, seller, sign-in and invoices no", () => {
    for (const p of ["/", "/marketplace", "/marketplace/some-ea", "/calendar", "/community/post/1", "/dashboard", "/cart", "/administrator-guide"]) {
      expect(chatAllowedOn(p), p).toBe(true);
    }
    for (const p of ["/admin", "/admin/users", "/seller", "/seller/products/new", "/auth/sign-in", "/invoices/abc"]) {
      expect(chatAllowedOn(p), p).toBe(false);
    }
    expect(chatAllowedOn(null)).toBe(true);
  });

  it("is hidden while an administrator views the site as a member, and while a full-height drawer is open", () => {
    expect(chatVisible({ pathname: "/calendar", impersonating: false, overlayOpen: false })).toBe(true);
    expect(chatVisible({ pathname: "/calendar", impersonating: true, overlayOpen: false })).toBe(false);
    expect(chatVisible({ pathname: "/calendar", impersonating: false, overlayOpen: true })).toBe(false);
    expect(chatVisible({ pathname: "/admin", impersonating: false, overlayOpen: false })).toBe(false);
  });
});

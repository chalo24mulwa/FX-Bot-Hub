import { describe, expect, it } from "vitest";
import { hostRedirects, parseHostList } from "./host-redirects";

describe("hostRedirects", () => {
  it("folds www into the primary host and nothing else by default", () => {
    const rules = hostRedirects({ NEXT_PUBLIC_APP_URL: "https://nurumarkets.com" });
    expect(rules).toEqual([
      { source: "/api/:path*", has: [{ type: "host", value: "www\\.nurumarkets\\.com" }], destination: "https://nurumarkets.com/api/:path*", permanent: true },
      { source: "/:path*", has: [{ type: "host", value: "www\\.nurumarkets\\.com" }], destination: "https://nurumarkets.com/:path*", statusCode: 301 },
    ]);
  });

  it("sends every legacy host to the same path on the primary host (301 for pages, 308 for the API)", () => {
    const rules = hostRedirects({ NEXT_PUBLIC_APP_URL: "https://nurumarkets.com", LEGACY_REDIRECT_HOSTS: "fxbothub.com, WWW.fxbothub.com" });
    const hosts = [...new Set(rules.map((r) => r.has[0].value))];
    expect(hosts).toEqual(["www\\.nurumarkets\\.com", "fxbothub\\.com", "www\\.fxbothub\\.com"]);
    const pages = rules.filter((r) => r.source === "/:path*");
    expect(pages.every((r) => r.statusCode === 301 && r.destination === "https://nurumarkets.com/:path*")).toBe(true);
    const api = rules.filter((r) => r.source === "/api/:path*");
    expect(api.every((r) => r.permanent === true && r.statusCode === undefined)).toBe(true);
    // The API rule has to come first, or the catch-all would answer /api requests with a 301.
    expect(rules.findIndex((r) => r.source === "/api/:path*")).toBeLessThan(rules.findIndex((r) => r.source === "/:path*"));
  });

  it("never redirects the primary host to itself", () => {
    const rules = hostRedirects({ NEXT_PUBLIC_APP_URL: "https://nurumarkets.com", LEGACY_REDIRECT_HOSTS: "nurumarkets.com" });
    expect(rules.some((r) => r.has[0].value === "nurumarkets\\.com")).toBe(false);
  });

  it("keeps today's behaviour before the switch: www.fxbothub.com -> fxbothub.com", () => {
    const rules = hostRedirects({ NEXT_PUBLIC_APP_URL: "https://fxbothub.com" });
    expect(rules.map((r) => [r.has[0].value, r.destination])).toEqual([
      ["www\\.fxbothub\\.com", "https://fxbothub.com/api/:path*"],
      ["www\\.fxbothub\\.com", "https://fxbothub.com/:path*"],
    ]);
  });

  it("does nothing for local development", () => {
    expect(hostRedirects({ NEXT_PUBLIC_APP_URL: "http://localhost:3000", LEGACY_REDIRECT_HOSTS: "fxbothub.com" })).toEqual([]);
    expect(hostRedirects({})).toEqual([]);
  });
});

describe("parseHostList", () => {
  it("accepts plain hostnames only, deduplicated and lowercased", () => {
    expect(parseHostList("'fxbothub.com,www.fxbothub.com, fxbothub.com'")).toEqual(["fxbothub.com", "www.fxbothub.com"]);
    expect(parseHostList("https://fxbothub.com, fxbothub.com/path, *.evil.com, localhost, 1.2.3.4")).toEqual([]);
    expect(parseHostList(undefined)).toEqual([]);
  });
});

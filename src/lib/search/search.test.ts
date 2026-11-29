import { describe, expect, it } from "vitest";
import { matchPageItems, normalizeQuery, scoreFields, searchTerms } from "./terms";
import { searchGuideContent, searchSitePages, searchTutorialContent, SITE_PAGES } from "./site-content";
import { isSearchEntityType, SEARCH_ENTITY_TYPES, SEARCH_TYPE_LABELS } from "./types";

describe("query normalisation", () => {
  it("trims, collapses spaces, caps length and takes the first of repeated params", () => {
    expect(normalizeQuery("  gold   scalper ")).toBe("gold scalper");
    expect(normalizeQuery(["eurusd", "x"])).toBe("eurusd");
    expect(normalizeQuery(undefined)).toBe("");
    expect(normalizeQuery("a".repeat(500))).toHaveLength(100);
  });

  it("splits into lower-case unique terms, at most six", () => {
    expect(searchTerms("Gold GOLD Scalper")).toEqual(["gold", "scalper"]);
    expect(searchTerms("a b c d e f g h")).toHaveLength(6);
    expect(searchTerms("   ")).toEqual([]);
  });
});

describe("scoreFields", () => {
  it("needs every term somewhere and weights the field each hit lands in", () => {
    const fields = [
      { text: "Gold Night Scalper", weight: 5 },
      { text: "An MT5 robot for XAUUSD", weight: 2 },
    ];
    expect(scoreFields(fields, ["gold"])).toBe(5);
    expect(scoreFields(fields, ["gold", "mt5"])).toBe(7);
    expect(scoreFields(fields, ["gold", "silver"])).toBe(0);
    expect(scoreFields(fields, [])).toBe(0);
  });

  it("tolerates missing fields", () => {
    expect(scoreFields([{ text: null, weight: 5 }, { text: undefined, weight: 1 }], ["x"])).toBe(0);
  });
});

describe("matchPageItems (the search box's 'On this page' matches)", () => {
  const items = [
    { title: "Trend Rider EA", url: "/marketplace/trend-rider", subtitle: "Follows the trend on gold", keywords: "MT5 EA" },
    { title: "Gold Scalper", url: "/marketplace/gold-scalper", subtitle: "Fast scalping", keywords: "MT4 EA" },
    { title: "RSI Divergence", url: "/marketplace/rsi", subtitle: null, keywords: "MT5 INDICATOR" },
  ];

  it("puts title matches before subtitle/keyword matches", () => {
    expect(matchPageItems(items, "gold").map((i) => i.url)).toEqual(["/marketplace/gold-scalper", "/marketplace/trend-rider"]);
  });

  it("matches keywords that aren't visible (platform, type)", () => {
    expect(matchPageItems(items, "mt5 indicator").map((i) => i.title)).toEqual(["RSI Divergence"]);
  });

  it("returns nothing for a blank query or no match, and honours the limit", () => {
    expect(matchPageItems(items, "  ")).toEqual([]);
    expect(matchPageItems(items, "zzz")).toEqual([]);
    expect(matchPageItems(items, "ea", 1)).toHaveLength(1);
  });
});

describe("site content search", () => {
  it("finds site sections by name and by the words people use for them", () => {
    expect(searchSitePages("calendar", 5)[0]).toMatchObject({ type: "page", url: "/calendar" });
    expect(searchSitePages("affiliate", 5).map((r) => r.url)).toContain("/partnership");
    expect(searchSitePages("vps", 5).map((r) => r.url)).toContain("/vps");
    expect(searchSitePages("qwertyuiop", 5)).toEqual([]);
  });

  it("every site page is a same-site path and appears once", () => {
    for (const page of SITE_PAGES) expect(page.url.startsWith("/")).toBe(true);
    expect(new Set(SITE_PAGES.map((p) => p.url)).size).toBe(SITE_PAGES.length);
  });

  it("searches guides and tutorials and links to them", () => {
    const guides = searchGuideContent("expert advisor", 3);
    expect(guides.length).toBeGreaterThan(0);
    expect(guides.every((g) => g.type === "guide" && g.url.startsWith("/guides/"))).toBe(true);
    const tutorials = searchTutorialContent("install", 3);
    expect(tutorials.length).toBeGreaterThan(0);
    expect(tutorials.every((t) => t.type === "tutorial" && t.url.startsWith("/tutorials/"))).toBe(true);
    expect(searchGuideContent("   ", 3)).toEqual([]);
  });
});

describe("result types", () => {
  it("every type has a label and the guard accepts only known types", () => {
    for (const t of SEARCH_ENTITY_TYPES) expect(SEARCH_TYPE_LABELS[t]).toBeTruthy();
    expect(isSearchEntityType("vps")).toBe(true);
    expect(isSearchEntityType("users")).toBe(false);
    expect(isSearchEntityType(undefined)).toBe(false);
  });
});

import { describe, expect, it } from "vitest";
import { anonymisedEmail, deletionBlockers, type DeletionFacts } from "./deletion-rules";

const clean: DeletionFacts = { role: "USER", liveListings: 0, sellerBalanceCents: 0, openPayouts: 0, unpaidPartnerCommissions: 0 };

describe("account deletion rules", () => {
  it("lets an ordinary member close their account", () => {
    expect(deletionBlockers(clean)).toEqual([]);
    expect(deletionBlockers({ ...clean, role: "SELLER" })).toEqual([]);
  });
  it("never lets staff close their own account", () => {
    for (const role of ["MODERATOR", "ADMIN", "SUPER_ADMIN"]) expect(deletionBlockers({ ...clean, role })).toHaveLength(1);
  });
  it("blocks while money or live listings are outstanding", () => {
    expect(deletionBlockers({ ...clean, liveListings: 2 })[0]).toMatch(/2 live or in-review listings/);
    expect(deletionBlockers({ ...clean, sellerBalanceCents: 1 })).toHaveLength(1);
    expect(deletionBlockers({ ...clean, openPayouts: 1 })).toHaveLength(1);
    expect(deletionBlockers({ ...clean, unpaidPartnerCommissions: 3 })).toHaveLength(1);
    expect(deletionBlockers({ ...clean, liveListings: 1, openPayouts: 1 })).toHaveLength(2);
  });
  it("anonymised emails are unique per user and unroutable", () => {
    expect(anonymisedEmail("abc")).not.toBe(anonymisedEmail("abd"));
    expect(anonymisedEmail("abc")).toMatch(/\.invalid$/);
  });
});

import { describe, expect, it } from "vitest";
import { assetLinksFor, parseFingerprints } from "./asset-links";

const FP = "AA:BB:CC:DD:EE:FF:00:11:22:33:44:55:66:77:88:99:AA:BB:CC:DD:EE:FF:00:11:22:33:44:55:66:77:88:99";

describe("assetlinks.json", () => {
  it("is an empty list until a fingerprint is configured", () => {
    expect(assetLinksFor(undefined)).toEqual([]);
    expect(assetLinksFor("not-a-fingerprint")).toEqual([]);
  });
  it("lists the app with each well-formed fingerprint (normalised to upper case)", () => {
    const links = assetLinksFor(`${FP.toLowerCase()}, junk ${FP.replace("AA", "AB")}`);
    expect(links).toHaveLength(1);
    expect(links[0].target.package_name).toBe("com.nurumarkets.app");
    expect(links[0].target.sha256_cert_fingerprints).toHaveLength(2);
    expect(links[0].target.sha256_cert_fingerprints[0]).toBe(FP);
  });
  it("rejects fingerprints of the wrong length", () => {
    expect(parseFingerprints("AA:BB")).toEqual([]);
  });
});

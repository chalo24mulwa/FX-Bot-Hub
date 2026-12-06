import { describe, expect, it } from "vitest";
import { challengeFor, createHandoffCode, isValidChallenge, verifyHandoffCode } from "./app-handoff";

const SECRET = "test-secret-test-secret-test-secret";
const VERIFIER = "v".repeat(43);
const NOW = 1_800_000_000;

describe("app sign-in handoff", () => {
  const challenge = challengeFor(VERIFIER);
  const code = () => createHandoffCode(SECRET, { userId: "user_1", challenge, nowSeconds: NOW });

  it("challenges are 43 base64url characters", () => {
    expect(isValidChallenge(challenge)).toBe(true);
    expect(isValidChallenge("short")).toBe(false);
    expect(isValidChallenge("x".repeat(44))).toBe(false);
    expect(isValidChallenge(undefined)).toBe(false);
  });

  it("redeems a fresh code with its own verifier", () => {
    expect(verifyHandoffCode(SECRET, code(), VERIFIER, NOW + 5)).toBe("user_1");
  });

  it("refuses an expired code", () => {
    expect(verifyHandoffCode(SECRET, code(), VERIFIER, NOW + 121)).toBeNull();
  });

  it("refuses a different verifier (a stolen code alone is useless)", () => {
    expect(verifyHandoffCode(SECRET, code(), "w".repeat(43), NOW + 5)).toBeNull();
  });

  it("refuses a tampered payload or signature, a wrong secret and malformed input", () => {
    const [payload, sig] = code().split(".");
    const forged = Buffer.from(JSON.stringify({ u: "admin_1", c: challenge, e: NOW + 100 })).toString("base64url");
    expect(verifyHandoffCode(SECRET, `${forged}.${sig}`, VERIFIER, NOW + 5)).toBeNull();
    expect(verifyHandoffCode(SECRET, `${payload}.${sig}x`, VERIFIER, NOW + 5)).toBeNull();
    expect(verifyHandoffCode("another-secret-another-secret-0000", code(), VERIFIER, NOW + 5)).toBeNull();
    expect(verifyHandoffCode(SECRET, "garbage", VERIFIER, NOW)).toBeNull();
    expect(verifyHandoffCode(SECRET, `${code()}.extra`, VERIFIER, NOW)).toBeNull();
    expect(verifyHandoffCode(SECRET, code(), "short", NOW)).toBeNull();
    expect(verifyHandoffCode(SECRET, 42, VERIFIER, NOW)).toBeNull();
  });
});

import { createVerify, generateKeyPairSync } from "node:crypto";
import { describe, expect, it } from "vitest";
import { buildFcmMessage, buildServiceAccountJwt, isDeadTokenResponse, parseServiceAccount, safePushLink } from "./fcm-mapping";

const { privateKey, publicKey } = generateKeyPairSync("rsa", {
  modulusLength: 2048,
  privateKeyEncoding: { type: "pkcs8", format: "pem" },
  publicKeyEncoding: { type: "spki", format: "pem" },
});
const json = JSON.stringify({ project_id: "nuru-test", client_email: "svc@nuru-test.iam.gserviceaccount.com", private_key: privateKey });

describe("FCM sender (pure parts)", () => {
  it("parses a service account from raw JSON or base64, and rejects junk", () => {
    expect(parseServiceAccount(json)?.projectId).toBe("nuru-test");
    expect(parseServiceAccount(Buffer.from(json).toString("base64"))?.clientEmail).toContain("@");
    expect(parseServiceAccount(undefined)).toBeNull();
    expect(parseServiceAccount("{not json")).toBeNull();
    expect(parseServiceAccount(JSON.stringify({ project_id: "x" }))).toBeNull();
  });

  it("restores newlines that an env file flattened to a literal backslash-n", () => {
    // The key text contains a backslash followed by "n" (two characters), not a real newline.
    const flat = JSON.stringify({ project_id: "p", client_email: "e@x", private_key: "-----BEGIN-----\\nabc\\n-----END-----" });
    const key = parseServiceAccount(flat)!.privateKey;
    expect(key).toBe("-----BEGIN-----\nabc\n-----END-----");
  });

  it("signs a verifiable RS256 assertion for the messaging scope", () => {
    const account = parseServiceAccount(json)!;
    const jwt = buildServiceAccountJwt(account, 1_800_000_000);
    const [h, c, s] = jwt.split(".");
    expect(JSON.parse(Buffer.from(c, "base64url").toString())).toMatchObject({ iss: account.clientEmail, scope: "https://www.googleapis.com/auth/firebase.messaging", exp: 1_800_003_600 });
    expect(createVerify("RSA-SHA256").update(`${h}.${c}`).verify(publicKey, Buffer.from(s, "base64url"))).toBe(true);
  });

  it("only carries same-site paths as the tap target", () => {
    expect(safePushLink("/dashboard/orders")).toBe("/dashboard/orders");
    for (const bad of ["https://evil.example", "//evil.example", "/\\evil", "javascript:alert(1)", undefined]) expect(safePushLink(bad)).toBeUndefined();
  });

  it("builds a bounded message and omits an unsafe link", () => {
    const m = buildFcmMessage("tok", { title: "x".repeat(500), body: "y".repeat(900), link: "https://evil.example" });
    expect(m.message.notification.title).toHaveLength(120);
    expect(m.message.notification.body).toHaveLength(300);
    expect("data" in m.message).toBe(false);
    expect(buildFcmMessage("tok", { title: "t", link: "/calendar" }).message.data).toEqual({ link: "/calendar" });
  });

  it("recognises tokens that will never work again", () => {
    expect(isDeadTokenResponse(404, "")).toBe(true);
    expect(isDeadTokenResponse(400, '{"error":{"status":"INVALID_ARGUMENT"}}')).toBe(true);
    expect(isDeadTokenResponse(500, "")).toBe(false);
    expect(isDeadTokenResponse(401, "")).toBe(false);
  });
});

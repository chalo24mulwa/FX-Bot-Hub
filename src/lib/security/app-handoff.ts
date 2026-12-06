import { createHash, createHmac, timingSafeEqual } from "node:crypto";

/**
 * Sign-in handoff for the Android/Windows apps (PKCE-style, stateless).
 *
 * Google refuses OAuth inside an embedded WebView, so the app sends the person to the system browser to sign in
 * with Google; the site then hands a short-lived, signed code back to the app through a deep link
 * (nurumarkets://auth-return?code=…), and the app's WebView redeems it for a normal session.
 *
 *  - The app makes a random `verifier`, keeps it (localStorage of its own WebView) and sends only
 *    `challenge = base64url(sha256(verifier))` to the browser.
 *  - The code binds user + challenge + expiry under an HMAC (AUTH_SECRET). Stealing the code from the deep link
 *    isn't enough: redeeming also needs the verifier, which never left the app.
 *  - Nothing is stored; a code is only good for CODE_LIFETIME_SECONDS.
 *
 * Pure (the secret is passed in) so it is unit-tested without the environment. See docs/APPS.md.
 */

export const CODE_LIFETIME_SECONDS = 120;
/** base64url of a SHA-256 digest is always 43 characters. */
const CHALLENGE_PATTERN = /^[A-Za-z0-9_-]{43}$/;
const VERIFIER_PATTERN = /^[A-Za-z0-9_-]{32,128}$/;

const b64url = (buffer: Buffer) => buffer.toString("base64url");

export function isValidChallenge(value: unknown): value is string {
  return typeof value === "string" && CHALLENGE_PATTERN.test(value);
}

export function challengeFor(verifier: string): string {
  return b64url(createHash("sha256").update(verifier).digest());
}

function sign(secret: string, payload: string): string {
  return b64url(createHmac("sha256", secret).update(`app-handoff.${payload}`).digest());
}

export function createHandoffCode(secret: string, input: { userId: string; challenge: string; nowSeconds?: number }): string {
  const now = input.nowSeconds ?? Math.floor(Date.now() / 1000);
  const payload = b64url(Buffer.from(JSON.stringify({ u: input.userId, c: input.challenge, e: now + CODE_LIFETIME_SECONDS })));
  return `${payload}.${sign(secret, payload)}`;
}

/** Returns the user id when the code is genuine, unexpired and was made for this verifier; otherwise null. */
export function verifyHandoffCode(secret: string, code: unknown, verifier: unknown, nowSeconds = Math.floor(Date.now() / 1000)): string | null {
  if (typeof code !== "string" || code.length > 512 || typeof verifier !== "string" || !VERIFIER_PATTERN.test(verifier)) return null;
  const [payload, signature, extra] = code.split(".");
  if (!payload || !signature || extra !== undefined) return null;

  const expected = Buffer.from(sign(secret, payload));
  const given = Buffer.from(signature);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;

  let data: { u?: unknown; c?: unknown; e?: unknown };
  try {
    data = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
  } catch {
    return null;
  }
  if (typeof data.u !== "string" || typeof data.c !== "string" || typeof data.e !== "number") return null;
  if (data.e < nowSeconds) return null;

  const challenge = Buffer.from(challengeFor(verifier));
  const bound = Buffer.from(data.c);
  if (challenge.length !== bound.length || !timingSafeEqual(challenge, bound)) return null;
  return data.u;
}

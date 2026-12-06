import { createHash, randomBytes } from "node:crypto";
import { test, expect, request as playwrightRequest, type Page } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import { signIn, E2E_BUYER } from "./helpers";

// The Android/Windows apps are shells around this site; these specs cover every website-side piece they rely on:
// the Google sign-in handoff, paid-item behaviour inside the Android app, push-device registration, account
// deletion (a Google Play requirement) and the legal pages.

const db = new PrismaClient();
test.afterAll(async () => {
  await db.$disconnect();
});

const ANDROID_UA = "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36 NuruMarketsApp/1.0 (Android)";
const WINDOWS_UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36 Edg/130.0.0.0 NuruMarketsApp/1.0.0 (Windows)";

const b64url = (b: Buffer) => b.toString("base64url");
function makeVerifier() {
  const verifier = b64url(randomBytes(32));
  return { verifier, challenge: b64url(createHash("sha256").update(verifier).digest()) };
}

test.describe("legal pages", () => {
  for (const [path, heading] of [
    ["/privacy", "Privacy Policy"],
    ["/terms", "Terms of Use"],
    ["/account-deletion", "Delete Your Account"],
  ] as const) {
    test(`${path} renders and is linked from the footer`, async ({ page }) => {
      await page.goto(path);
      await expect(page.getByRole("heading", { level: 1, name: heading })).toBeVisible();
      await expect(page.getByRole("navigation", { name: "Contents" })).toBeVisible();
      await expect(page.getByRole("navigation", { name: "Legal" }).getByRole("link", { name: heading === "Delete Your Account" ? "Delete your account" : heading })).toBeVisible();
    });
  }
});

test("assetlinks.json is valid JSON (an empty list until a fingerprint is configured)", async ({ request }) => {
  const res = await request.get("/.well-known/assetlinks.json");
  expect(res.ok()).toBe(true);
  expect(Array.isArray(await res.json())).toBe(true);
});

test.describe("inside the Android app", () => {
  test.use({ userAgent: ANDROID_UA });

  test("paid products show a note instead of the buy button; free ones still download", async ({ page }) => {
    await page.goto("/marketplace/e2e-subscription-product");
    await expect(page.getByTestId("app-paid-notice")).toBeVisible();
    await expect(page.getByRole("button", { name: /Download it/ })).toHaveCount(0);

    await page.goto("/marketplace/e2e-free-product");
    await expect(page.getByRole("button", { name: "Free Download" })).toHaveCount(2);
    await expect(page.getByTestId("app-paid-notice")).toHaveCount(0);
  });
});

test.describe("inside the Windows app", () => {
  test.use({ userAgent: WINDOWS_UA });

  test("paid products keep the normal buy button", async ({ page }) => {
    await page.goto("/marketplace/e2e-subscription-product");
    await expect(page.getByRole("button", { name: /Download it/ })).toHaveCount(2);
    await expect(page.getByTestId("app-paid-notice")).toHaveCount(0);
  });
});

test.describe("Google sign-in handoff", () => {
  test("the start page rejects a bad challenge and accepts a well-formed one", async ({ page }) => {
    await page.goto("/auth/app-google?c=nope");
    await expect(page.getByRole("heading", { name: "This sign-in link isn't valid" })).toBeVisible();

    await page.goto(`/auth/app-google?c=${makeVerifier().challenge}`);
    // Google isn't configured in CI, so the page says so instead of redirecting to an error page.
    await expect(page.getByRole("heading", { name: /Google sign-in isn't switched on|Opening Google/ })).toBeVisible();
  });

  test("completing needs a session and a valid challenge", async ({ page }) => {
    await page.goto(`/auth/app-complete?c=${makeVerifier().challenge}`);
    await expect(page).toHaveURL(/\/auth\/sign-in/);
  });

  test("a code minted for a signed-in member signs the app in — with the right verifier only", async ({ browser, baseURL }) => {
    const { verifier, challenge } = makeVerifier();

    // The system browser: already signed in, mints the code and offers the deep link.
    const browserContext = await browser.newContext();
    const browserPage = await browserContext.newPage();
    await signIn(browserPage, E2E_BUYER);
    await browserPage.goto(`/auth/app-complete?c=${challenge}`);
    const link = browserPage.getByRole("link", { name: "Open Nuru Markets" });
    await expect(link).toBeVisible();
    const href = (await link.getAttribute("href"))!;
    expect(href).toMatch(/^nurumarkets:\/\/auth-return\?code=/);
    const code = decodeURIComponent(href.split("code=")[1]);
    await browserContext.close();

    async function redeem(page: Page, withVerifier: string) {
      await page.goto("/auth/sign-in");
      await page.evaluate(
        ([v]) => localStorage.setItem("nuru:app-verifier", JSON.stringify({ verifier: v, next: "/dashboard", at: Date.now() })),
        [withVerifier],
      );
      await page.goto(`/auth/app-return?code=${encodeURIComponent(code)}`);
    }

    // The app's WebView (no cookies): a wrong verifier — i.e. someone who only saw the code — gets nothing.
    const attackerContext = await browser.newContext({ baseURL });
    const attacker = await attackerContext.newPage();
    await redeem(attacker, makeVerifier().verifier);
    await expect(attacker.getByRole("heading", { name: "We couldn't finish signing you in" })).toBeVisible();
    const attackerSession = await (await attackerContext.request.get("/api/auth/session")).json();
    expect(attackerSession?.user).toBeUndefined();
    await attackerContext.close();

    // The real app has the verifier it generated, and ends up signed in as the same member.
    const appContext = await browser.newContext({ baseURL });
    const app = await appContext.newPage();
    await redeem(app, verifier);
    await expect(app).toHaveURL(/\/dashboard/);
    const session = await (await appContext.request.get("/api/auth/session")).json();
    expect(session.user.email).toBe(E2E_BUYER);
    await appContext.close();
  });
});

test.describe("push device registration", () => {
  const token = `e2e-push-${randomBytes(24).toString("hex")}`;

  test("needs a session, validates input, and a device can be registered and removed", async ({ page, baseURL }) => {
    const origin = { origin: baseURL! };
    const anon = await playwrightRequest.newContext({ baseURL: baseURL!, extraHTTPHeaders: origin });
    expect((await anon.post("/api/push/register", { data: { token, platform: "ANDROID" } })).status()).toBe(401);

    await signIn(page, E2E_BUYER);
    const bad = await page.request.post("/api/push/register", { data: { token: "short", platform: "ANDROID" }, headers: origin });
    expect(bad.ok()).toBe(false);
    const noOrigin = await page.request.post("/api/push/register", { data: { token, platform: "ANDROID" } });
    expect(noOrigin.status()).toBe(403);

    const ok = await page.request.post("/api/push/register", { data: { token, platform: "ANDROID" }, headers: origin });
    expect(ok.status()).toBe(201);
    const buyer = await db.user.findFirstOrThrow({ where: { email: E2E_BUYER } });
    expect(await db.pushDevice.count({ where: { token, userId: buyer.id } })).toBe(1);
    // Registering the same token again just refreshes it.
    expect((await page.request.post("/api/push/register", { data: { token, platform: "ANDROID" }, headers: origin })).status()).toBe(201);
    expect(await db.pushDevice.count({ where: { token } })).toBe(1);

    // Signing out of the app removes the device without needing a session.
    expect((await anon.delete("/api/push/register", { data: { token } })).ok()).toBe(true);
    expect(await db.pushDevice.count({ where: { token } })).toBe(0);
    await anon.dispose();
  });
});

test.describe("account deletion", () => {
  const stamp = Date.now();
  const email = `e2e-delete-${stamp}@fxbotmarket.local`;
  const password = "Delete-me-123";

  test("a member can close their account; it is anonymised and can no longer sign in", async ({ page }) => {
    await page.goto("/auth/sign-up");
    await page.getByLabel("Name").fill("Leaving Member");
    await page.getByLabel("Email").fill(email);
    await page.getByLabel("Password", { exact: true }).fill(password);
    await page.getByRole("button", { name: "Sign up" }).click();
    await expect(page).toHaveURL(/\/auth\/sign-in$/);
    await signIn(page, email, password);

    const user = await db.user.findUniqueOrThrow({ where: { email } });

    await page.goto("/dashboard/security");
    const button = page.getByRole("button", { name: "Delete my account" });
    await expect(button).toBeDisabled(); // nothing typed yet
    await page.getByLabel("Your password").fill("wrong-password");
    await page.getByLabel("Type DELETE to confirm").fill("DELETE");
    await button.click();
    await expect(page.getByRole("alert").filter({ hasText: "That password is incorrect." })).toBeVisible();
    expect((await db.user.findUniqueOrThrow({ where: { id: user.id } })).email).toBe(email); // untouched

    await page.getByLabel("Your password").fill(password);
    await button.click();
    await expect(page).toHaveURL(/account=closed/);

    const after = await db.user.findUniqueOrThrow({ where: { id: user.id } });
    expect(after.email).toMatch(/@deleted\.nurumarkets\.invalid$/);
    expect(after.name).toBe("Deleted member");
    expect(after.password).toBeNull();
    expect(after.bannedAt).not.toBeNull();

    // The old credentials no longer work.
    await page.goto("/auth/sign-in");
    await page.getByLabel("Email").fill(email);
    await page.getByLabel("Password", { exact: true }).fill(password);
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page.getByText("Invalid email or password.")).toBeVisible();
  });

  test("a seller with a live listing is told what to do first and cannot delete", async ({ page }) => {
    await signIn(page, "e2e-seller@fxbotmarket.local");
    await page.goto("/dashboard/security");
    await expect(page.getByText(/live or in-review listing/)).toBeVisible();
    await expect(page.getByRole("button", { name: "Delete my account" })).toBeDisabled();
  });
});

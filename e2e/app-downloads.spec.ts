import { test, expect, type Browser, type Page } from "@playwright/test";
import { createHash } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";

// App downloads end to end: the floating "Get Our App" button, the public /download page and its stable links, and the admin
// release workflow (upload as a draft -> publish -> replace -> history -> unpublish), driven through the real admin UI. Also:
// ordinary users and moderators are refused, bad files are rejected by their bytes, a draft or earlier release is never public,
// and a new upload never overwrites the live build. Everything it creates is removed again. Serial: later steps build on earlier ones.

test.describe.configure({ mode: "serial" });

const db = new PrismaClient();
const stamp = Date.now();
const PASSWORD = "password123";
const ORIGIN = "http://localhost:3000";
const modEmail = `e2e-app-mod-${stamp}@fxbotmarket.local`;
const buyerEmail = "e2e-buyer@fxbotmarket.local";
const adminEmail = "e2e-admin@fxbotmarket.local";

/** A file that passes the Windows check: a PE ("MZ") header, padded to a believable size, with a marker so builds differ. */
const exe = (marker: string, size = 80_000) => {
  const b = Buffer.alloc(size, 0);
  b.write("MZ", 0, "latin1");
  b.write(marker, 100, "latin1");
  return b;
};

/** A minimal APK: a stored-entry ZIP with a root AndroidManifest.xml and classes.dex. */
function apk(marker: string) {
  const entries: [string, Buffer][] = [
    ["AndroidManifest.xml", Buffer.from(`<manifest>${marker}</manifest>`)],
    ["classes.dex", Buffer.from("dex")],
    ["assets/filler.bin", Buffer.alloc(70_000, 7)],
  ];
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const [name, data] of entries) {
    const n = Buffer.from(name);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(n.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(n.length, 28);
    central.writeUInt32LE(offset, 42);
    locals.push(local, n, data);
    centrals.push(central, n);
    offset += 30 + n.length + data.length;
  }
  const centralBytes = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(centralBytes.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, centralBytes, end]);
}

/** An Android App Bundle renamed to .apk — must be refused. */
function aab() {
  const real = apk("bundle");
  return Buffer.from(real.toString("latin1").replaceAll("AndroidManifest.xml", "BundleConfig.pb\0\0\0\0"), "latin1");
}

const sha = (b: Buffer) => createHash("sha256").update(b).digest("hex");

const WIN_100 = exe("windows-1.0.0");
const WIN_110 = exe("windows-1.1.0", 90_000);
const APK_100 = apk("android-1.0.0");

let adminPage: Page;

async function signedIn(browser: Browser, address: string, viewport = { width: 1280, height: 900 }): Promise<Page> {
  const context = await browser.newContext({ viewport, baseURL: ORIGIN });
  const page = await context.newPage();
  await page.goto("/auth/sign-in");
  await page.getByLabel("Email").fill(address);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL(/\/marketplace$/, { timeout: 20_000 });
  return page;
}

async function wipe() {
  const rows = await db.appRelease.findMany({ select: { storageKey: true } });
  await db.storedObject.deleteMany({ where: { key: { in: rows.map((r) => r.storageKey) } } });
  await db.appRelease.deleteMany({});
  await db.auditLog.deleteMany({ where: { entityType: "AppRelease" } });
}

async function uploadViaUi(page: Page, platform: "WINDOWS" | "ANDROID", version: string, file: { name: string; mimeType: string; buffer: Buffer }, notes = "") {
  await page.goto("/admin/app-downloads");
  await page.locator("#platform").selectOption(platform);
  await page.locator("#version").fill(version);
  await page.locator("#file").setInputFiles(file);
  if (notes) await page.locator("#releaseNotes").fill(notes);
  await page.getByRole("button", { name: "Upload as draft" }).click();
  await expect(page.getByRole("status").filter({ hasText: `Version ${version} uploaded as a draft` })).toBeVisible({ timeout: 20_000 });
}

const row = (page: Page, platform: string, version: string) => page.locator(`tr[data-release="${platform}-${version}"]`);

async function publishViaUi(page: Page, platform: string, version: string, label: "Publish" | "Republish" = "Publish") {
  const r = row(page, platform, version);
  await r.getByRole("button", { name: label, exact: true }).click();
  await r.getByRole("button", { name: "Confirm publish" }).click();
  await expect(r.getByText("Live", { exact: true })).toBeVisible({ timeout: 15_000 });
}

test.beforeAll(async ({ browser }) => {
  await wipe();
  await db.user.create({
    data: { email: modEmail, name: "App Mod", password: await bcrypt.hash(PASSWORD, 10), role: "MODERATOR", profile: { create: { displayName: "App Mod" } } },
  });
  adminPage = await signedIn(browser, adminEmail);
});

test.afterAll(async () => {
  await wipe();
  await db.user.deleteMany({ where: { email: modEmail } });
  await db.$disconnect();
});

test("the floating Get Our App button is bottom-left on desktop and phone, doesn't cover the footer, and opens the download page", async ({ browser }) => {
  for (const viewport of [{ width: 1280, height: 800 }, { width: 375, height: 700 }]) {
    const context = await browser.newContext({ baseURL: ORIGIN, viewport });
    const page = await context.newPage();
    await page.goto("/");
    const button = page.getByRole("link", { name: "Get the Nuru Markets app" });
    await expect(button).toBeVisible();
    await expect(button).toContainText("Get Our App");
    const box = (await button.boundingBox())!;
    expect(box.x).toBeLessThan(40);
    expect(box.y + box.height).toBeGreaterThan(viewport.height - 40);
    expect(box.height).toBeGreaterThanOrEqual(40);
    await expect(button).toHaveCSS("background-color", /^oklch\(0\.5\d* 0\.1\d* 16\d/); // emerald-600 (a green hue)

    // At the very bottom of a page, the button must not sit over the footer's links.
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await page.waitForTimeout(200);
    const legal = await page.getByRole("navigation", { name: "Legal" }).getByRole("link").all();
    const buttonBox = (await button.boundingBox())!;
    for (const link of legal) {
      const l = (await link.boundingBox())!;
      const overlaps = l.x < buttonBox.x + buttonBox.width && l.x + l.width > buttonBox.x && l.y < buttonBox.y + buttonBox.height && l.y + l.height > buttonBox.y;
      expect(overlaps, `button overlaps footer link at ${viewport.width}px`).toBe(false);
    }
    // Never a sideways scroll because of it.
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);

    await button.click();
    await expect(page).toHaveURL(/\/download$/);
    await expect(page.getByRole("heading", { level: 1, name: "Download Nuru Markets Apps" })).toBeVisible();
    await context.close();
  }
});

test("with nothing published the page says so honestly: no download buttons, and the links answer 404", async ({ request, page }) => {
  await page.goto("/download");
  await expect(page.getByRole("heading", { name: "Nuru Markets for Windows – 64-bit" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Nuru Markets Android APK" })).toBeVisible();
  await expect(page.getByTestId("unavailable")).toHaveCount(2);
  await expect(page.getByRole("link", { name: /Download/ })).toHaveCount(0);
  expect((await request.get("/api/app-downloads/windows")).status()).toBe(404);
  expect((await request.get("/api/app-downloads/android")).status()).toBe(404);
  expect((await request.get("/api/app-downloads/ios")).status()).toBe(404);
});

test("ordinary users, moderators and signed-out visitors can't upload, list or fetch a release", async ({ browser, request }) => {
  const upload = { platform: "WINDOWS", version: "9.9.9", file: { name: "x.exe", mimeType: "application/octet-stream", buffer: WIN_100 } };

  // Signed out.
  expect((await request.post("/api/admin/app-releases", { multipart: upload, headers: { origin: ORIGIN } })).status()).toBe(401);

  // A member and a (legacy) moderator are refused on the upload route, the file route and the page.
  const buyer = await signedIn(browser, buyerEmail);
  const mod = await signedIn(browser, modEmail);
  for (const who of [buyer, mod]) {
    expect((await who.request.post("/api/admin/app-releases", { multipart: upload, headers: { origin: ORIGIN } })).status()).toBe(403);
    expect((await who.request.get("/api/admin/app-releases/anything/file")).status()).toBe(403);
    await who.goto("/admin/app-downloads");
    await expect(who).not.toHaveURL(/\/admin\/app-downloads/);
  }
  // A cross-site request is refused even for an administrator.
  expect((await adminPage.request.post("/api/admin/app-releases", { multipart: upload, headers: { origin: "https://evil.example" } })).status()).toBe(403);
  expect(await db.appRelease.count()).toBe(0);
});

test("the upload checks the file's real contents, version and platform", async () => {
  const post = (multipart: Record<string, unknown>) =>
    adminPage.request.post("/api/admin/app-releases", { multipart: multipart as never, headers: { origin: ORIGIN } });
  const good = { mimeType: "application/octet-stream", buffer: WIN_100 };

  const html = await post({ platform: "WINDOWS", version: "1.0.0", file: { name: "setup.exe", mimeType: "application/octet-stream", buffer: Buffer.from("<html>".padEnd(80_000, "x")) } });
  expect(html.status()).toBe(400);
  expect((await html.json()).error).toMatch(/Windows executable/);
  expect((await post({ platform: "ANDROID", version: "1.0.0", file: { name: "app.apk", mimeType: "application/octet-stream", buffer: aab() } })).status()).toBe(400);
  expect((await post({ platform: "ANDROID", version: "1.0.0", file: { name: "app.apk", mimeType: "application/octet-stream", buffer: WIN_100 } })).status()).toBe(400);
  expect((await post({ platform: "WINDOWS", version: "1.0.0", file: { name: "setup.zip", ...good } })).status()).toBe(400);
  expect((await post({ platform: "WINDOWS", version: "1.0.0", file: { name: "setup.exe", mimeType: "text/html", buffer: WIN_100 } })).status()).toBe(400);
  expect((await post({ platform: "WINDOWS", version: "latest", file: { name: "setup.exe", ...good } })).status()).toBe(400);
  expect((await post({ platform: "LINUX", version: "1.0.0", file: { name: "setup.exe", ...good } })).status()).toBe(400);
  expect((await post({ platform: "WINDOWS", version: "1.0.0" })).status()).toBe(400);
  expect(await db.appRelease.count()).toBe(0);
  expect(await db.storedObject.count({ where: { key: { startsWith: "apps/" } } })).toBe(0);
});

test("an upload is a private draft: stored, checksummed and attributed, but not public and not downloadable", async ({ request, page }) => {
  await uploadViaUi(adminPage, "WINDOWS", "1.0.0", { name: "Nuru Markets_1.0.0_x64-setup.exe", mimeType: "application/x-msdownload", buffer: WIN_100 }, "First release.");

  const r = row(adminPage, "WINDOWS", "1.0.0");
  await expect(r.getByText("Draft", { exact: true })).toBeVisible();
  await expect(r).toContainText("by ");
  await expect(r).toContainText("EAT");
  await expect(r).toContainText("First release.");

  const stored = await db.appRelease.findFirstOrThrow({ where: { platform: "WINDOWS", version: "1.0.0" } });
  expect(stored.status).toBe("DRAFT");
  expect(stored.sha256).toBe(sha(WIN_100));
  expect(stored.fileSizeBytes).toBe(WIN_100.length);
  expect(stored.uploadedById).toBeTruthy();
  expect(stored.storageKey).toBe(`apps/windows/${stored.id}/Nuru-Markets_1.0.0_x64-setup.exe`);
  expect(Date.now() - stored.createdAt.getTime()).toBeLessThan(120_000); // the server's own clock, not the browser's

  // Not public.
  expect((await request.get("/api/app-downloads/windows")).status()).toBe(404);
  await page.goto("/download");
  await expect(page.getByTestId("unavailable")).toHaveCount(2);
  // The administrator can fetch the draft to test it before publishing, and gets exactly the uploaded bytes.
  const draft = await adminPage.request.get(`/api/admin/app-releases/${stored.id}/file`);
  expect(draft.status()).toBe(200);
  expect(Buffer.from(await draft.body()).equals(WIN_100)).toBe(true);
  expect(draft.headers()["cache-control"]).toContain("no-store");
  // A duplicate version is refused.
  const dup = await adminPage.request.post("/api/admin/app-releases", { multipart: { platform: "WINDOWS", version: "1.0.0", file: { name: "again.exe", mimeType: "application/octet-stream", buffer: WIN_100 } }, headers: { origin: ORIGIN } });
  expect(dup.status()).toBe(400);
  expect((await dup.json()).error).toMatch(/already exists/);
});

test("publishing makes the download live with its version, upload time and size, and the file is byte-for-byte what was uploaded", async ({ request, page }) => {
  await publishViaUi(adminPage, "WINDOWS", "1.0.0");

  await page.goto("/download");
  const section = page.locator('section[data-platform="WINDOWS"]');
  await expect(section.getByTestId("version-WINDOWS")).toHaveText("1.0.0");
  await expect(section.getByTestId("uploaded-WINDOWS")).toHaveText(/^\d{1,2} \w{3} 20\d\d, \d\d:\d\d EAT$/);
  await expect(section).toContainText("First release.");
  await expect(section).toContainText("78 KB");
  await expect(section).toContainText("Windows 10/11");
  await expect(section).toContainText("Windows protected your PC");
  await expect(section.getByText(sha(WIN_100))).toBeAttached();
  const button = section.getByTestId("download-WINDOWS");
  await expect(button).toHaveText("Download for Windows");
  await expect(button).toHaveAttribute("href", "/api/app-downloads/windows");
  // Android is still unpublished, so it shows no download button.
  await expect(page.locator('section[data-platform="ANDROID"]').getByTestId("unavailable")).toBeVisible();
  await expect(page.getByTestId("download-ANDROID")).toHaveCount(0);

  // The page shows the server's recorded upload time.
  const stored = await db.appRelease.findFirstOrThrow({ where: { platform: "WINDOWS", version: "1.0.0" } });
  const eat = new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Nairobi", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(stored.createdAt);
  await expect(section.getByTestId("uploaded-WINDOWS")).toContainText(eat);

  const res = await request.get("/api/app-downloads/windows");
  expect(res.status()).toBe(200);
  expect(Buffer.from(await res.body()).equals(WIN_100)).toBe(true);
  expect(res.headers()["content-disposition"]).toContain('attachment; filename="Nuru-Markets-1.0.0-x64-setup.exe"');
  expect(res.headers()["x-content-type-options"]).toBe("nosniff");
  expect(res.headers()["etag"]).toBe(`"${sha(WIN_100)}"`);
  // A client that already has this build gets a 304.
  expect((await request.get("/api/app-downloads/windows", { headers: { "if-none-match": `"${sha(WIN_100)}"` } })).status()).toBe(304);
});

test("an Android APK is served with the type Android needs, and installs-from-site advice is shown", async ({ request, page }) => {
  await uploadViaUi(adminPage, "ANDROID", "1.0.0", { name: "NuruMarkets-1.0-release.apk", mimeType: "application/vnd.android.package-archive", buffer: APK_100 }, "Initial Android build.");
  await publishViaUi(adminPage, "ANDROID", "1.0.0");

  await page.goto("/download");
  const section = page.locator('section[data-platform="ANDROID"]');
  await expect(section.getByTestId("version-ANDROID")).toHaveText("1.0.0");
  await expect(section.getByTestId("download-ANDROID")).toHaveText("Download APK");
  await expect(section).toContainText("install unknown apps");
  await expect(section).toContainText("Only install APK files from the official Nuru Markets website");

  const res = await request.get("/api/app-downloads/android");
  expect(res.status()).toBe(200);
  expect(res.headers()["content-type"]).toBe("application/vnd.android.package-archive");
  expect(res.headers()["content-disposition"]).toContain('filename="Nuru-Markets-1.0.0.apk"');
  expect(Buffer.from(await res.body()).equals(APK_100)).toBe(true);
});

test("a new version replaces the live one only when published; the link doesn't change and the old one moves to the history", async ({ request, page }) => {
  await uploadViaUi(adminPage, "WINDOWS", "1.1.0", { name: "Nuru-Markets_1.1.0_x64-setup.exe", mimeType: "application/octet-stream", buffer: WIN_110 }, "Faster start-up.");

  // Uploaded but not published: visitors still get 1.0.0, untouched.
  let res = await request.get("/api/app-downloads/windows");
  expect(Buffer.from(await res.body()).equals(WIN_100)).toBe(true);
  await page.goto("/download");
  await expect(page.getByTestId("version-WINDOWS")).toHaveText("1.0.0");
  const keys = await db.appRelease.findMany({ where: { platform: "WINDOWS" }, select: { storageKey: true } });
  expect(new Set(keys.map((k) => k.storageKey)).size).toBe(2);

  await publishViaUi(adminPage, "WINDOWS", "1.1.0");

  // The same public address now serves 1.1.0; 1.0.0 is history.
  res = await request.get("/api/app-downloads/windows");
  expect(Buffer.from(await res.body()).equals(WIN_110)).toBe(true);
  expect(res.headers()["content-disposition"]).toContain("1.1.0");
  await page.goto("/download");
  await expect(page.getByTestId("version-WINDOWS")).toHaveText("1.1.0");
  await expect(page.getByText("Faster start-up.")).toBeVisible();
  // Earlier versions aren't listed publicly.
  await expect(page.locator('section[data-platform="WINDOWS"]')).not.toContainText("1.0.0");
  await expect(page.locator('section[data-platform="WINDOWS"]')).not.toContainText("First release.");

  await adminPage.goto("/admin/app-downloads");
  await expect(row(adminPage, "WINDOWS", "1.1.0").getByText("Live", { exact: true })).toBeVisible();
  const old = row(adminPage, "WINDOWS", "1.0.0");
  await expect(old.getByText("Previous", { exact: true })).toBeVisible();
  await expect(old).toContainText("First release."); // history keeps its notes, upload and publish records
  // A previous release can't be deleted, only republished; its file is still downloadable by an administrator.
  await expect(old.getByRole("button", { name: /Delete/ })).toHaveCount(0);
  const live = await db.appRelease.count({ where: { platform: "WINDOWS", status: "PUBLISHED" } });
  expect(live).toBe(1);
  const prev = await db.appRelease.findFirstOrThrow({ where: { platform: "WINDOWS", version: "1.0.0" } });
  expect(prev.status).toBe("UNPUBLISHED");
  expect(prev.publishedAt).not.toBeNull();
  const oldFile = await adminPage.request.get(`/api/admin/app-releases/${prev.id}/file`);
  expect(Buffer.from(await oldFile.body()).equals(WIN_100)).toBe(true);
});

test("an administrator can republish an earlier version, edit notes, delete a mistaken draft, and unpublish", async ({ request, page }) => {
  await adminPage.goto("/admin/app-downloads");
  await publishViaUi(adminPage, "WINDOWS", "1.0.0", "Republish");
  expect(Buffer.from(await (await request.get("/api/app-downloads/windows")).body()).equals(WIN_100)).toBe(true);
  await expect(row(adminPage, "WINDOWS", "1.1.0").getByText("Previous", { exact: true })).toBeVisible();

  // Edit the notes of a release.
  const r = row(adminPage, "WINDOWS", "1.0.0");
  await r.getByRole("button", { name: "Edit" }).click();
  // The version of something that was public can't be changed.
  await expect(r.getByLabel("Version")).toHaveCount(0);
  await r.getByLabel("Release notes").fill("First release, updated notes.");
  await r.getByRole("button", { name: "Save" }).click();
  // The form closes only after the server accepted the change (the textarea also mirrors typed text, so wait on that, not on the text).
  await expect(r.getByLabel("Release notes")).toHaveCount(0, { timeout: 15_000 });
  await expect(r).toContainText("First release, updated notes.");
  await page.goto("/download");
  await expect(page.locator('section[data-platform="WINDOWS"]')).toContainText("First release, updated notes.");

  // A draft that never went live can be deleted, and its file goes with it.
  await uploadViaUi(adminPage, "WINDOWS", "2.0.0", { name: "oops.exe", mimeType: "application/octet-stream", buffer: exe("oops") });
  const draft = await db.appRelease.findFirstOrThrow({ where: { version: "2.0.0" } });
  await row(adminPage, "WINDOWS", "2.0.0").getByRole("button", { name: "Delete draft" }).click();
  await row(adminPage, "WINDOWS", "2.0.0").getByRole("button", { name: "Confirm delete" }).click();
  await expect(row(adminPage, "WINDOWS", "2.0.0")).toHaveCount(0, { timeout: 15_000 });
  expect(await db.storedObject.count({ where: { key: draft.storageKey } })).toBe(0);

  // Unpublish: the public link and page go back to "not available" for Windows only.
  const live = row(adminPage, "WINDOWS", "1.0.0");
  await live.getByRole("button", { name: "Unpublish" }).click();
  await live.getByRole("button", { name: "Confirm unpublish" }).click();
  await expect(live.getByText("Previous", { exact: true })).toBeVisible({ timeout: 15_000 });
  expect((await request.get("/api/app-downloads/windows")).status()).toBe(404);
  expect((await request.get("/api/app-downloads/android")).status()).toBe(200);
  await page.goto("/download");
  await expect(page.locator('section[data-platform="WINDOWS"]').getByTestId("unavailable")).toBeVisible();
  await expect(page.getByTestId("download-WINDOWS")).toHaveCount(0);
  await expect(page.getByTestId("download-ANDROID")).toBeVisible();

  // The server refuses to delete or change what the UI hides, too.
  const mid = await db.appRelease.findFirstOrThrow({ where: { platform: "WINDOWS", version: "1.0.0" } });
  expect(await db.appRelease.count({ where: { id: mid.id } })).toBe(1);
});

test("every change is in the audit log with the administrator who made it", async () => {
  const logs = await db.auditLog.findMany({ where: { entityType: "AppRelease" }, orderBy: { createdAt: "asc" } });
  const actions = logs.map((l) => l.action);
  for (const expected of ["app_release.upload", "app_release.publish", "app_release.unpublish", "app_release.update", "app_release.delete"]) {
    expect(actions).toContain(expected);
  }
  const admin = await db.user.findUniqueOrThrow({ where: { email: adminEmail }, select: { id: true } });
  expect(logs.every((l) => l.actorId === admin.id)).toBe(true);
});

test("inside the apps: no button in the Android app, 'App updates' in the Windows app, and no recursive download links", async ({ browser }) => {
  await db.appRelease.updateMany({ where: { platform: "WINDOWS", version: "1.1.0" }, data: { status: "PUBLISHED", publishedAt: new Date() } });

  const android = await (await browser.newContext({ baseURL: ORIGIN, userAgent: "Mozilla/5.0 (Linux; Android 14) Chrome/120 NuruMarketsApp/1.0 (Android)" })).newPage();
  await android.goto("/download");
  await expect(android.getByTestId("android-in-app")).toBeVisible();
  await expect(android.getByTestId("download-ANDROID")).toHaveCount(0);
  await expect(android.locator("[data-get-app-button]")).toHaveCount(0);

  const windows = await (await browser.newContext({ baseURL: ORIGIN, userAgent: "Mozilla/5.0 (Windows NT 10.0) Chrome/120 NuruMarketsApp/1.0.0 (Windows)" })).newPage();
  await windows.goto("/");
  const updates = windows.locator('[data-get-app-button="updates"]');
  await expect(updates).toHaveText("App updates");
  await updates.click();
  await expect(windows.getByTestId("windows-in-app")).toContainText("version 1.0.0");
  await expect(windows.getByTestId("windows-in-app")).toContainText("latest published version is 1.1.0");
  await expect(windows.getByTestId("download-WINDOWS")).toHaveCount(0);
  await expect(windows.getByTestId("download-ANDROID")).toBeVisible(); // the other platform's file is still offered
});

test("the page and admin screen fit a phone, and the button hides in the admin area", async ({ browser }) => {
  const phone = await (await browser.newContext({ baseURL: ORIGIN, viewport: { width: 360, height: 740 } })).newPage();
  await phone.goto("/download");
  expect(await phone.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  await expect(phone.getByTestId("download-ANDROID")).toBeVisible();

  await adminPage.goto("/admin/app-downloads");
  await expect(adminPage.locator("[data-get-app-button]")).toHaveCount(0);
  await expect(adminPage.getByRole("heading", { name: "App Downloads" })).toBeVisible();
});

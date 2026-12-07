import { describe, expect, it } from "vitest";
import {
  MAX_APP_FILE_BYTES,
  appReleaseKey,
  checkAppFile,
  compareVersions,
  formatFileSize,
  formatReleaseDateTime,
  listZipEntryNames,
  normalizeVersion,
  platformFromSlug,
  publicDownloadName,
  releaseTransitions,
  sanitizeFileName,
} from "./releases";
import { getAppButtonMode } from "./get-app-button";
import { appVersionFromUserAgent } from "./user-agent";
import { can } from "@/lib/authorization/permissions";
import { requiredActionForAdminPath } from "@/lib/admin/route-permissions";

/** A minimal ZIP: stored (uncompressed) entries, local headers + central directory + end record. Enough for the validator. */
function zip(entries: Record<string, string>, padTo = 60_000): Uint8Array {
  const enc = new TextEncoder();
  const chunks: number[][] = [];
  const central: number[][] = [];
  let offset = 0;
  const u16 = (n: number) => [n & 255, (n >> 8) & 255];
  const u32 = (n: number) => [n & 255, (n >> 8) & 255, (n >> 16) & 255, (n >>> 24) & 255];
  for (const [name, body] of Object.entries(entries)) {
    const nameBytes = [...enc.encode(name)];
    const data = [...enc.encode(body)];
    const local = [...u32(0x04034b50), ...u16(20), ...u16(0), ...u16(0), ...u16(0), ...u16(0), ...u32(0), ...u32(data.length), ...u32(data.length), ...u16(nameBytes.length), ...u16(0), ...nameBytes, ...data];
    central.push([...u32(0x02014b50), ...u16(20), ...u16(20), ...u16(0), ...u16(0), ...u16(0), ...u16(0), ...u32(0), ...u32(data.length), ...u32(data.length), ...u16(nameBytes.length), ...u16(0), ...u16(0), ...u16(0), ...u16(0), ...u32(0), ...u32(offset), ...nameBytes]);
    chunks.push(local);
    offset += local.length;
  }
  const centralBytes = central.flat();
  const end = [...u32(0x06054b50), ...u16(0), ...u16(0), ...u16(central.length), ...u16(central.length), ...u32(centralBytes.length), ...u32(offset), ...u16(0)];
  const out = [...chunks.flat(), ...centralBytes, ...end];
  // Pad inside the last entry's body is awkward; instead append filler before the end record by growing the first entry's data.
  const body = Uint8Array.from(out);
  if (body.length >= padTo) return body;
  const bigEntries = { ...entries, "assets/filler.bin": "x".repeat(padTo - body.length) };
  return Object.keys(bigEntries).length === Object.keys(entries).length ? body : zip(bigEntries, 0);
}

const APK_ENTRIES = { "AndroidManifest.xml": "<manifest/>", "classes.dex": "dex", "META-INF/CERT.RSA": "sig" };
const exe = (size = 80_000) => {
  const b = new Uint8Array(size);
  b[0] = 0x4d;
  b[1] = 0x5a;
  return b;
};

describe("versions", () => {
  it("accepts dotted numbers, an optional v and a pre-release suffix", () => {
    expect(normalizeVersion("1.0.1")).toBe("1.0.1");
    expect(normalizeVersion(" v2.3 ")).toBe("2.3");
    expect(normalizeVersion("1.2.3-beta.1")).toBe("1.2.3-beta.1");
  });
  it("rejects anything else", () => {
    for (const bad of ["", "1", "latest", "1.0.x", "../1.0", "1.0 final", "1.2.3.4.5", "1".repeat(40) + ".0"]) expect(normalizeVersion(bad)).toBeNull();
  });
  it("orders numerically, not as text, and puts a pre-release before its release", () => {
    expect(compareVersions("1.10", "1.9")).toBe(1);
    expect(compareVersions("1.0", "1.0.0")).toBe(0);
    expect(compareVersions("2.0.0-beta.1", "2.0.0")).toBe(-1);
    expect(compareVersions("1.0.1", "1.0.2")).toBe(-1);
  });
});

describe("checkAppFile — Windows", () => {
  it("accepts a PE executable and reports its size", () => {
    const r = checkAppFile({ platform: "WINDOWS", fileName: "Nuru Markets_1.0.0_x64-setup.exe", mimeType: "application/x-msdownload", bytes: exe() });
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.fileName).toBe("Nuru-Markets_1.0.0_x64-setup.exe");
      expect(r.sizeBytes).toBe(80_000);
      expect(r.contentType).toBe("application/octet-stream");
    }
  });
  it("accepts an empty browser MIME type (common for .exe)", () => {
    expect(checkAppFile({ platform: "WINDOWS", fileName: "a.exe", mimeType: "", bytes: exe() }).ok).toBe(true);
  });
  it("accepts an .msi by its OLE header", () => {
    const b = new Uint8Array(80_000);
    [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1].forEach((v, i) => (b[i] = v));
    expect(checkAppFile({ platform: "WINDOWS", fileName: "setup.msi", mimeType: "application/x-msi", bytes: b }).ok).toBe(true);
  });
  it("refuses a web page or script renamed to .exe, other extensions, wrong MIME types, and tiny files", () => {
    const html = new TextEncoder().encode("<html>".padEnd(80_000, "x"));
    expect(checkAppFile({ platform: "WINDOWS", fileName: "a.exe", mimeType: "", bytes: html }).ok).toBe(false);
    expect(checkAppFile({ platform: "WINDOWS", fileName: "a.zip", mimeType: "", bytes: exe() }).ok).toBe(false);
    expect(checkAppFile({ platform: "WINDOWS", fileName: "a.bat", mimeType: "", bytes: exe() }).ok).toBe(false);
    expect(checkAppFile({ platform: "WINDOWS", fileName: "a.exe", mimeType: "text/html", bytes: exe() }).ok).toBe(false);
    expect(checkAppFile({ platform: "WINDOWS", fileName: "a.exe", mimeType: "", bytes: exe(100) }).ok).toBe(false);
    expect(checkAppFile({ platform: "WINDOWS", fileName: "a.msi", mimeType: "", bytes: exe() }).ok).toBe(false);
  });
  it("refuses a file over the size limit", () => {
    const r = checkAppFile({ platform: "WINDOWS", fileName: "a.exe", mimeType: "", bytes: exe(MAX_APP_FILE_BYTES + 1) });
    expect(r.ok).toBe(false);
  });
});

describe("checkAppFile — Android", () => {
  it("accepts an APK (a ZIP with a root manifest and Dalvik code)", () => {
    const bytes = zip(APK_ENTRIES);
    expect(listZipEntryNames(bytes)).toEqual(expect.arrayContaining(["AndroidManifest.xml", "classes.dex"]));
    const r = checkAppFile({ platform: "ANDROID", fileName: "NuruMarkets-1.0-release.apk", mimeType: "application/vnd.android.package-archive", bytes });
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.contentType).toBe("application/vnd.android.package-archive");
  });
  it("refuses an App Bundle, a plain zip, a manifest-less archive and a renamed non-zip", () => {
    const aab = zip({ "BundleConfig.pb": "x", "base/manifest/AndroidManifest.xml": "x", "base/dex/classes.dex": "x" });
    expect(checkAppFile({ platform: "ANDROID", fileName: "app.apk", mimeType: "", bytes: aab }).ok).toBe(false);
    expect(checkAppFile({ platform: "ANDROID", fileName: "app.apk", mimeType: "", bytes: zip({ "readme.txt": "hi" }) }).ok).toBe(false);
    expect(checkAppFile({ platform: "ANDROID", fileName: "app.apk", mimeType: "", bytes: zip({ "AndroidManifest.xml": "x" }) }).ok).toBe(false);
    expect(checkAppFile({ platform: "ANDROID", fileName: "app.apk", mimeType: "", bytes: exe() }).ok).toBe(false);
    expect(checkAppFile({ platform: "ANDROID", fileName: "app.aab", mimeType: "", bytes: zip(APK_ENTRIES) }).ok).toBe(false);
    expect(checkAppFile({ platform: "ANDROID", fileName: "app.apk", mimeType: "text/plain", bytes: zip(APK_ENTRIES) }).ok).toBe(false);
  });
  it("doesn't read past a truncated archive", () => {
    const bytes = zip(APK_ENTRIES);
    expect(listZipEntryNames(bytes.subarray(0, 40))).toBeNull();
  });
});

describe("names, keys and links", () => {
  it("sanitises file names to a safe base name", () => {
    expect(sanitizeFileName("..\\..\\evil name?.exe")).toBe("evil-name-.exe");
    expect(sanitizeFileName("C:/x/y/app.apk")).toBe("app.apk");
  });
  it("gives every release its own storage key (a new upload can't overwrite a live one)", () => {
    expect(appReleaseKey("WINDOWS", "abc", "a.exe")).toBe("apps/windows/abc/a.exe");
    expect(appReleaseKey("WINDOWS", "abc", "a.exe")).not.toBe(appReleaseKey("WINDOWS", "abd", "a.exe"));
  });
  it("maps URL segments to platforms and names the saved file", () => {
    expect(platformFromSlug("windows")).toBe("WINDOWS");
    expect(platformFromSlug("android")).toBe("ANDROID");
    expect(platformFromSlug("ios")).toBeNull();
    expect(publicDownloadName("ANDROID", "1.0.1", "x.apk")).toBe("Nuru-Markets-1.0.1.apk");
    expect(publicDownloadName("WINDOWS", "1.0.1", "x.exe")).toBe("Nuru-Markets-1.0.1-x64-setup.exe");
  });
});

describe("display", () => {
  it("shows the server's time in East Africa Time", () => {
    expect(formatReleaseDateTime(new Date("2026-12-07T11:32:00Z"))).toBe("7 Dec 2026, 14:32 EAT");
    expect(formatReleaseDateTime("2026-12-31T22:30:00Z")).toBe("1 Jan 2027, 01:30 EAT");
    expect(formatReleaseDateTime("nonsense")).toBe("");
  });
  it("formats sizes", () => {
    expect(formatFileSize(2_099_771)).toBe("2.0 MB");
    expect(formatFileSize(3_700_000)).toBe("3.5 MB");
    expect(formatFileSize(900)).toBe("900 B");
    expect(formatFileSize(51_200)).toBe("50 KB");
  });
});

describe("release lifecycle rules", () => {
  it("only a never-published draft can be deleted or have its version changed", () => {
    expect(releaseTransitions("DRAFT", false)).toMatchObject({ canPublish: true, canUnpublish: false, canDelete: true, canEditVersion: true });
    expect(releaseTransitions("PUBLISHED", true)).toMatchObject({ canPublish: false, canUnpublish: true, canDelete: false, canEditVersion: false });
    expect(releaseTransitions("UNPUBLISHED", true)).toMatchObject({ canPublish: true, canUnpublish: false, canDelete: false, canEditVersion: false });
  });
});

describe("authorization", () => {
  it("only administrators may manage app builds (not moderators, scoped admin roles, sellers or members)", () => {
    expect(can("ADMIN", "app_release:manage")).toBe(true);
    expect(can("SUPER_ADMIN", "app_release:manage")).toBe(true);
    expect(can("MODERATOR", "app_release:manage")).toBe(false);
    expect(can({ role: "MODERATOR", adminRoles: ["CONTENT"] }, "app_release:manage")).toBe(false);
    expect(can("SELLER", "app_release:manage")).toBe(false);
    expect(can("USER", "app_release:manage")).toBe(false);
  });
  it("gates the admin page with the same action", () => {
    expect(requiredActionForAdminPath("/admin/app-downloads")).toBe("app_release:manage");
    expect(requiredActionForAdminPath("/admin/app-downloads/")).toBe("app_release:manage");
  });
});

describe("floating Get Our App button", () => {
  it("shows on ordinary pages", () => {
    expect(getAppButtonMode({ pathname: "/", inApp: null, overlayOpen: false })).toBe("get");
    expect(getAppButtonMode({ pathname: "/download", inApp: null, overlayOpen: false })).toBe("get");
  });
  it("is hidden in the back office, on invoices, behind a full-height panel and inside the Android app", () => {
    expect(getAppButtonMode({ pathname: "/admin/users", inApp: null, overlayOpen: false })).toBe("hidden");
    expect(getAppButtonMode({ pathname: "/invoices/x", inApp: null, overlayOpen: false })).toBe("hidden");
    expect(getAppButtonMode({ pathname: "/calendar", inApp: null, overlayOpen: true })).toBe("hidden");
    expect(getAppButtonMode({ pathname: "/", inApp: "android", overlayOpen: false })).toBe("hidden");
  });
  it("becomes an updates link inside the Windows app", () => {
    expect(getAppButtonMode({ pathname: "/", inApp: "windows", overlayOpen: false })).toBe("updates");
  });
  it("reads the app version from the user-agent marker", () => {
    expect(appVersionFromUserAgent("Mozilla/5.0 NuruMarketsApp/1.2.3 (Windows)")).toBe("1.2.3");
    expect(appVersionFromUserAgent("Mozilla/5.0 Chrome")).toBeNull();
  });
});

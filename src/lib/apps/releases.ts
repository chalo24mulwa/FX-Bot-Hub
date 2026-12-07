// Pure rules for the app-download feature (Windows installer / Android APK): what an upload must look like, how a
// release is named, and how its facts are shown. No database, framework or Node-only imports (the admin upload form runs this in the browser), so everything here is unit-tested.

export type AppPlatformKey = "WINDOWS" | "ANDROID";

export const APP_PLATFORMS: readonly AppPlatformKey[] = ["WINDOWS", "ANDROID"];

/** URL segment <-> platform, for the stable download links (`/api/app-downloads/windows`). */
export const PLATFORM_SLUGS: Record<AppPlatformKey, string> = { WINDOWS: "windows", ANDROID: "android" };

export function platformFromSlug(slug: string): AppPlatformKey | null {
  const entry = (Object.entries(PLATFORM_SLUGS) as [AppPlatformKey, string][]).find(([, s]) => s === slug);
  return entry ? entry[0] : null;
}

export function isAppPlatform(value: unknown): value is AppPlatformKey {
  return value === "WINDOWS" || value === "ANDROID";
}

export const PLATFORM_LABELS: Record<AppPlatformKey, string> = { WINDOWS: "Windows", ANDROID: "Android" };

export function downloadPathFor(platform: AppPlatformKey): string {
  return `/api/app-downloads/${PLATFORM_SLUGS[platform]}`;
}

// ---------------------------------------------------------------------------
// Limits
// ---------------------------------------------------------------------------

/** Anything smaller than this is not a real installer/APK. */
export const MIN_APP_FILE_BYTES = 50 * 1024;
/**
 * Upper bound per file. With no object storage the bytes are held in memory and in Postgres (see CLAUDE.md, "Seller file
 * uploads"), so this stays modest; today's real builds are 2-5 MB.
 */
export const MAX_APP_FILE_BYTES = 100 * 1024 * 1024;
export const MAX_NOTES_LENGTH = 4000;

interface PlatformSpec {
  extensions: readonly string[];
  /** MIME types browsers report for these files (the type is only a hint; the bytes decide). An empty type is allowed. */
  mimeTypes: readonly string[];
  /** Content type the file is served with. */
  servedContentType: string;
}

export const PLATFORM_SPECS: Record<AppPlatformKey, PlatformSpec> = {
  WINDOWS: {
    extensions: [".exe", ".msi"],
    mimeTypes: [
      "application/octet-stream",
      "application/vnd.microsoft.portable-executable",
      "application/x-msdownload",
      "application/x-dosexec",
      "application/x-msi",
      "application/x-ms-installer",
      "application/x-executable",
    ],
    servedContentType: "application/octet-stream",
  },
  ANDROID: {
    extensions: [".apk"],
    mimeTypes: ["application/vnd.android.package-archive", "application/octet-stream", "application/zip", "application/x-zip-compressed"],
    // Android's browser/installer only offers to install a download served as this type.
    servedContentType: "application/vnd.android.package-archive",
  },
};

// ---------------------------------------------------------------------------
// Version numbers
// ---------------------------------------------------------------------------

const VERSION_PATTERN = /^\d{1,6}(\.\d{1,6}){1,3}(-[0-9A-Za-z.]{1,20})?$/;

/** "1.2", "1.2.3", "1.2.3.4" optionally with a "-beta.1" style suffix; at most 32 characters. */
export function normalizeVersion(raw: string): string | null {
  const v = raw.trim().replace(/^v/i, "");
  if (v.length === 0 || v.length > 32 || !VERSION_PATTERN.test(v)) return null;
  return v;
}

/** Orders versions numerically part by part ("1.10" > "1.9"); a pre-release suffix sorts before the plain version. */
export function compareVersions(a: string, b: string): number {
  const [aMain, aPre = ""] = a.split("-", 2);
  const [bMain, bPre = ""] = b.split("-", 2);
  const ap = aMain.split(".").map(Number);
  const bp = bMain.split(".").map(Number);
  for (let i = 0; i < Math.max(ap.length, bp.length); i++) {
    const diff = (ap[i] ?? 0) - (bp[i] ?? 0);
    if (diff !== 0) return diff < 0 ? -1 : 1;
  }
  if (aPre === bPre) return 0;
  if (aPre === "") return 1;
  if (bPre === "") return -1;
  return aPre < bPre ? -1 : 1;
}

// ---------------------------------------------------------------------------
// File validation
// ---------------------------------------------------------------------------

export function fileExtensionOf(name: string): string {
  const dot = name.lastIndexOf(".");
  return dot === -1 ? "" : name.slice(dot).toLowerCase();
}

/** A safe stored/served file name: base name only, ASCII letters/digits/dot/dash/underscore/space-free. */
export function sanitizeFileName(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? "";
  const cleaned = base
    .normalize("NFKD")
    .replace(/[^\x20-\x7e]/g, "")
    .replace(/[^A-Za-z0-9._-]+/g, "-")
    .replace(/^[-.]+/, "")
    .replace(/-{2,}/g, "-");
  return cleaned.slice(-120);
}

const OLE_MAGIC = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];

/** Names of the entries in a ZIP archive, read from its central directory (no decompression). Null when it isn't a ZIP. */
export function listZipEntryNames(bytes: Uint8Array): string[] | null {
  if (bytes.length < 22 || bytes[0] !== 0x50 || bytes[1] !== 0x4b || bytes[2] !== 0x03 || bytes[3] !== 0x04) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  // End-of-central-directory record: signature 0x06054b50, within the last 64 KiB + 22 bytes.
  let eocd = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 22 - 65_535); i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd === -1) return null;
  const entries = view.getUint16(eocd + 10, true);
  let offset = view.getUint32(eocd + 16, true);
  const names: string[] = [];
  for (let n = 0; n < entries; n++) {
    if (offset + 46 > bytes.length || view.getUint32(offset, true) !== 0x02014b50) return null;
    const nameLength = view.getUint16(offset + 28, true);
    const extraLength = view.getUint16(offset + 30, true);
    const commentLength = view.getUint16(offset + 32, true);
    if (offset + 46 + nameLength > bytes.length) return null;
    names.push(new TextDecoder().decode(bytes.subarray(offset + 46, offset + 46 + nameLength)));
    offset += 46 + nameLength + extraLength + commentLength;
  }
  return names;
}

export interface AppFileInput {
  platform: AppPlatformKey;
  fileName: string;
  /** Browser-reported type; may be empty. */
  mimeType: string;
  bytes: Uint8Array;
}

export type AppFileCheck = { ok: true; fileName: string; contentType: string; sizeBytes: number } | { ok: false; error: string };

/**
 * Accepts exactly one kind of file per platform: a Windows installer (.exe with a PE header, or .msi) or an Android APK
 * (a ZIP holding a root AndroidManifest.xml and Dalvik code — an .aab bundle or a renamed web page fails). The extension
 * is checked, the browser's MIME type is only allowed to be a plausible one, and the actual bytes decide.
 */
export function checkAppFile(input: AppFileInput): AppFileCheck {
  const spec = PLATFORM_SPECS[input.platform];
  const fileName = sanitizeFileName(input.fileName);
  const ext = fileExtensionOf(fileName);
  const label = PLATFORM_LABELS[input.platform];

  if (!fileName || !spec.extensions.includes(ext)) {
    return { ok: false, error: `A ${label} release must be a ${spec.extensions.join(" or ")} file.` };
  }
  const mime = input.mimeType.trim().toLowerCase().split(";")[0];
  if (mime && !spec.mimeTypes.includes(mime)) {
    return { ok: false, error: `That file's type (${mime}) isn't a ${label} installer.` };
  }
  const size = input.bytes.length;
  if (size < MIN_APP_FILE_BYTES) return { ok: false, error: "That file is too small to be a real app build." };
  if (size > MAX_APP_FILE_BYTES) return { ok: false, error: `That file is larger than the ${MAX_APP_FILE_BYTES / 1024 / 1024} MB limit.` };

  const b = input.bytes;
  if (input.platform === "WINDOWS") {
    if (ext === ".exe") {
      const isPe = b[0] === 0x4d && b[1] === 0x5a;
      if (!isPe) return { ok: false, error: "That file isn't a Windows executable (missing the MZ header)." };
    } else if (!OLE_MAGIC.every((byte, i) => b[i] === byte)) {
      return { ok: false, error: "That file isn't a Windows Installer (.msi) package." };
    }
  } else {
    const names = listZipEntryNames(b);
    if (!names) return { ok: false, error: "That file isn't a valid APK (it isn't a ZIP archive)." };
    if (names.some((n) => n === "BundleConfig.pb" || n.startsWith("base/"))) {
      return { ok: false, error: "That looks like an Android App Bundle (.aab). Upload the installable .apk instead." };
    }
    if (!names.includes("AndroidManifest.xml")) return { ok: false, error: "That file isn't an APK (no AndroidManifest.xml inside)." };
    if (!names.some((n) => /^classes\d*\.dex$/.test(n))) return { ok: false, error: "That file isn't an APK (no app code inside)." };
  }

  return {
    ok: true,
    fileName,
    contentType: spec.servedContentType,
    sizeBytes: size,
  };
}

/** Storage key for a release's file. Includes the release id, so two releases can never share (or overwrite) a key. */
export function appReleaseKey(platform: AppPlatformKey, releaseId: string, fileName: string): string {
  return `apps/${PLATFORM_SLUGS[platform]}/${releaseId}/${fileName}`;
}

/** Name the visitor's browser saves the file under, stable across releases of the same platform plus the version. */
export function publicDownloadName(platform: AppPlatformKey, version: string, storedName: string): string {
  const ext = fileExtensionOf(storedName) || (platform === "ANDROID" ? ".apk" : ".exe");
  return platform === "ANDROID" ? `Nuru-Markets-${version}${ext}` : `Nuru-Markets-${version}-x64-setup${ext}`;
}

// ---------------------------------------------------------------------------
// Display
// ---------------------------------------------------------------------------

export const DISPLAY_TIME_ZONE = "Africa/Nairobi";

/** "7 Dec 2026, 14:32 EAT" — the server's recorded time, in East Africa Time (UTC+3, no daylight saving). */
export function formatReleaseDateTime(date: Date | string): string {
  const d = typeof date === "string" ? new Date(date) : date;
  if (Number.isNaN(d.getTime())) return "";
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: DISPLAY_TIME_ZONE,
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(d);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return `${get("day")} ${get("month")} ${get("year")}, ${get("hour")}:${get("minute")} EAT`;
}

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  return `${(bytes / 1024 / 1024 / 1024).toFixed(2)} GB`;
}

/** Rules for who may do what to a release, so the UI, the actions and the tests agree. */
export function releaseTransitions(status: "DRAFT" | "PUBLISHED" | "UNPUBLISHED", everPublished: boolean) {
  return {
    canPublish: status !== "PUBLISHED",
    canUnpublish: status === "PUBLISHED",
    // Only a mistaken upload that never went live can be removed; anything that was public stays in the history.
    canDelete: status === "DRAFT" && !everPublished,
    canEditVersion: status === "DRAFT" && !everPublished,
  };
}

/** The Android package id of the Nuru Markets app (apps/mobile/capacitor.config.json `appId`). */
export const ANDROID_PACKAGE = "com.nurumarkets.app";

const FINGERPRINT = /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/;

/** Parses "AA:BB:…, CC:DD:…" (comma/space separated), keeping only well-formed SHA-256 fingerprints, upper-cased. */
export function parseFingerprints(raw: string | undefined): string[] {
  return (raw ?? "")
    .split(/[\s,]+/)
    .map((f) => f.trim().toUpperCase())
    .filter((f) => FINGERPRINT.test(f));
}

export function assetLinksFor(raw: string | undefined) {
  const fingerprints = parseFingerprints(raw);
  if (fingerprints.length === 0) return [];
  return [
    {
      relation: ["delegate_permission/common.handle_all_urls"],
      target: { namespace: "android_app", package_name: ANDROID_PACKAGE, sha256_cert_fingerprints: fingerprints },
    },
  ];
}

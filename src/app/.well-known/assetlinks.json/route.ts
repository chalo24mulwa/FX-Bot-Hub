import { NextResponse } from "next/server";
import { assetLinksFor } from "@/lib/apps/asset-links";

// Digital Asset Links: lets Android verify that the Nuru Markets app owns https://nurumarkets.com links (App Links).
// The fingerprints are the SHA-256 of the key the app is signed with — with Play App Signing that is the *app signing* key
// shown in Play Console (Setup → App signing), not the upload key. Unset = an empty list, which verifies nothing.
export const dynamic = "force-dynamic";

export function GET() {
  return NextResponse.json(assetLinksFor(process.env.ANDROID_APP_SHA256_FINGERPRINTS), {
    headers: { "Cache-Control": "public, max-age=3600" },
  });
}

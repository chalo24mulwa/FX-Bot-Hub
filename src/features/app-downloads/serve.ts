import { NextResponse } from "next/server";
import { storage } from "@/lib/storage";
import { contentDisposition } from "@/lib/storage/object-serving";
import { PLATFORM_SPECS, publicDownloadName, type AppPlatformKey } from "@/lib/apps/releases";

export interface ServableRelease {
  platform: AppPlatformKey;
  version: string;
  storageKey: string;
  fileName: string;
  sha256: string;
}

/**
 * Streams a release's file as an attachment. With database storage the response is the file itself (no second hop with a
 * token a proxy could cache); with a bucket it redirects to a short-lived signed URL. `sha256` doubles as the ETag, so a
 * client that already holds the current build gets a 304 instead of downloading it again.
 */
export async function serveReleaseFile(release: ServableRelease, request: Request, cacheControl: string): Promise<NextResponse> {
  const etag = `"${release.sha256}"`;
  if (request.headers.get("if-none-match") === etag) {
    return new NextResponse(null, { status: 304, headers: { ETag: etag, "Cache-Control": cacheControl } });
  }
  const fileName = publicDownloadName(release.platform, release.version, release.fileName);

  if (storage.readObject) {
    const object = await storage.readObject(release.storageKey);
    if (!object) return NextResponse.json({ error: "The file isn't available right now." }, { status: 404 });
    return new NextResponse(new Uint8Array(object.data), {
      headers: {
        "Content-Type": PLATFORM_SPECS[release.platform].servedContentType,
        "Content-Disposition": contentDisposition("attachment", fileName),
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": cacheControl,
        ETag: etag,
      },
    });
  }
  const url = await storage.getSignedDownloadUrl(release.storageKey, 120);
  return NextResponse.redirect(url, { status: 302, headers: { "Cache-Control": "no-store" } });
}

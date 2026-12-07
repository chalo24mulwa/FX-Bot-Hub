import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { RateLimitError, checkRateLimit } from "@/lib/security/rate-limit";
import { serveReleaseFile } from "@/features/app-downloads/serve";
import { platformFromSlug } from "@/lib/apps/releases";

// The stable public download links: /api/app-downloads/windows and /api/app-downloads/android always serve the build an
// administrator currently has published for that platform — the address never changes when a new version replaces the old.
// Draft and previous releases are never reachable from here. If nothing is published the answer is an honest 404.

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: Request, { params }: { params: Promise<{ platform: string }> }) {
  const platform = platformFromSlug((await params).platform);
  if (!platform) return NextResponse.json({ error: "Not found." }, { status: 404 });

  try {
    const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
    await checkRateLimit(ip, { bucket: "app-download", limit: 60, windowSeconds: 600 });
  } catch (err) {
    if (err instanceof RateLimitError) {
      return NextResponse.json({ error: "Too many downloads from this address. Please try again in a few minutes." }, { status: 429, headers: { "Retry-After": String(err.retryAfterSeconds) } });
    }
    throw err;
  }

  // Read fresh (not from the page's cache): a release that was just unpublished must stop being served at once.
  const release = await db.appRelease.findFirst({
    where: { platform, status: "PUBLISHED" },
    orderBy: { publishedAt: "desc" },
    select: { platform: true, version: true, storageKey: true, fileName: true, sha256: true },
  });
  if (!release) return NextResponse.json({ error: "No build is available for this platform yet." }, { status: 404 });
  // no-cache = always revalidate (the ETag is the file's SHA-256), so a new release is picked up at once.
  return serveReleaseFile(release, request, "public, no-cache");
}

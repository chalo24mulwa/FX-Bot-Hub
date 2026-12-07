import { db } from "@/lib/db";
import type { AppPlatformKey } from "@/lib/apps/releases";

// Reads for the app-download page. The public view of a release carries no storage key or uploader.

export interface PublishedRelease {
  id: string;
  platform: AppPlatformKey;
  version: string;
  releaseNotes: string | null;
  fileName: string;
  fileSizeBytes: number;
  sha256: string;
  /** Server-recorded upload time (ISO). */
  uploadedAt: string;
  publishedAt: string;
}

/**
 * The live build for each platform, in one query. Deliberately not cached: a publish or unpublish must show on the page at once
 * (a Redis-backed cache would hold the old answer until its TTL), the page is low-traffic, and it is a single indexed read.
 */
export async function getPublishedReleases(): Promise<Record<AppPlatformKey, PublishedRelease | null>> {
  const rows = await db.appRelease.findMany({
    where: { status: "PUBLISHED" },
    orderBy: { publishedAt: "desc" },
    select: { id: true, platform: true, version: true, releaseNotes: true, fileName: true, fileSizeBytes: true, sha256: true, createdAt: true, publishedAt: true },
  });
  const result: Record<AppPlatformKey, PublishedRelease | null> = { WINDOWS: null, ANDROID: null };
  for (const row of rows) {
    if (result[row.platform] || !row.publishedAt) continue; // newest published wins if data ever holds two
    result[row.platform] = {
      id: row.id,
      platform: row.platform,
      version: row.version,
      releaseNotes: row.releaseNotes,
      fileName: row.fileName,
      fileSizeBytes: row.fileSizeBytes,
      sha256: row.sha256,
      uploadedAt: row.createdAt.toISOString(),
      publishedAt: row.publishedAt.toISOString(),
    };
  }
  return result;
}

export interface AdminReleaseRow {
  id: string;
  platform: AppPlatformKey;
  version: string;
  releaseNotes: string | null;
  status: "DRAFT" | "PUBLISHED" | "UNPUBLISHED";
  fileName: string;
  fileSizeBytes: number;
  sha256: string;
  createdAt: Date;
  publishedAt: Date | null;
  unpublishedAt: Date | null;
  uploadedBy: string | null;
  publishedBy: string | null;
}

/** Every release, newest upload first, with the uploading/publishing administrators' names. Never cached. */
export async function listReleasesForAdmin(): Promise<AdminReleaseRow[]> {
  const rows = await db.appRelease.findMany({ orderBy: [{ createdAt: "desc" }] });
  const ids = [...new Set(rows.flatMap((r) => [r.uploadedById, r.publishedById]).filter((x): x is string => !!x))];
  const users = ids.length ? await db.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, email: true } }) : [];
  const label = (id: string | null) => {
    if (!id) return null;
    const u = users.find((x) => x.id === id);
    return u ? u.name?.trim() || u.email : "Removed account";
  };
  return rows.map((r) => ({
    id: r.id,
    platform: r.platform,
    version: r.version,
    releaseNotes: r.releaseNotes,
    status: r.status,
    fileName: r.fileName,
    fileSizeBytes: r.fileSizeBytes,
    sha256: r.sha256,
    createdAt: r.createdAt,
    publishedAt: r.publishedAt,
    unpublishedAt: r.unpublishedAt,
    uploadedBy: label(r.uploadedById),
    publishedBy: label(r.publishedById),
  }));
}

import { createHash, randomUUID } from "node:crypto";
import type { AppPlatform, Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { storage } from "@/lib/storage";
import { logger } from "@/lib/logger";
import { recordAuditLog } from "@/repositories/audit-log-repository";
import { AdminError, type AdminActor } from "@/features/admin/core";
import { MAX_NOTES_LENGTH, appReleaseKey, checkAppFile, normalizeVersion, releaseTransitions, type AppPlatformKey } from "@/lib/apps/releases";

// App release administration (Windows installer / Android APK). Called only from the upload route and the actions,
// which have already passed `requirePermission("app_release:manage")`. Rules that matter:
//  * An upload only ever creates a DRAFT under a brand-new storage key, so it can never overwrite a build that is live.
//  * Publishing re-checks that the stored file still exists, then atomically makes this release the one live build for its
//    platform and moves the previous live one to UNPUBLISHED (history). Serializable, so two administrators can't both win.
//  * Anything that was ever public is kept; only a draft that never went live can be deleted.
//  * Every change is written to the append-only audit log.

const audit = (actor: AdminActor, action: string, id: string, metadata: Prisma.InputJsonValue) =>
  recordAuditLog({ actorId: actor.id, action, entityType: "AppRelease", entityId: id, metadata, ipAddress: actor.ipAddress });

function cleanNotes(raw: string | null | undefined): string | null {
  const notes = (raw ?? "").replace(/\r\n/g, "\n").trim();
  if (notes.length > MAX_NOTES_LENGTH) throw new AdminError(`Release notes can be at most ${MAX_NOTES_LENGTH} characters.`);
  return notes || null;
}

export interface NewReleaseInput {
  platform: AppPlatformKey;
  version: string;
  releaseNotes?: string | null;
  fileName: string;
  mimeType: string;
  bytes: Uint8Array;
}

/** Validates and stores an upload as a DRAFT release. Nothing becomes public until `publishRelease`. */
export async function createRelease(actor: AdminActor, input: NewReleaseInput) {
  const version = normalizeVersion(input.version);
  if (!version) throw new AdminError("Enter a version like 1.2.0 (numbers separated by dots, optionally -beta.1).");
  const notes = cleanNotes(input.releaseNotes);
  const checked = checkAppFile({ platform: input.platform, fileName: input.fileName, mimeType: input.mimeType, bytes: input.bytes });
  if (!checked.ok) throw new AdminError(checked.error);

  const existing = await db.appRelease.findUnique({ where: { platform_version: { platform: input.platform, version } }, select: { id: true } });
  if (existing) throw new AdminError(`Version ${version} already exists for this platform. Use a new version number.`);

  const sha256 = createHash("sha256").update(input.bytes).digest("hex");
  const id = randomUUID();
  const storageKey = appReleaseKey(input.platform, id, checked.fileName);
  await storage.putObject({ key: storageKey, body: input.bytes, contentType: checked.contentType });
  try {
    const release = await db.appRelease.create({
      data: {
        id,
        platform: input.platform as AppPlatform,
        version,
        releaseNotes: notes,
        status: "DRAFT",
        storageKey,
        fileName: checked.fileName,
        fileSizeBytes: checked.sizeBytes,
        sha256,
        contentType: checked.contentType,
        uploadedById: actor.id,
      },
    });
    await audit(actor, "app_release.upload", id, { platform: input.platform, version, fileName: checked.fileName, sizeBytes: checked.sizeBytes, sha256: sha256 });
    return release;
  } catch (err) {
    await storage.deleteObject(storageKey).catch((e) => logger.warn("app release: couldn't remove an orphaned upload", { error: String(e) }));
    if (typeof err === "object" && err !== null && (err as { code?: string }).code === "P2002") {
      throw new AdminError(`Version ${version} already exists for this platform. Use a new version number.`);
    }
    throw err;
  }
}

/** Makes a release the live build for its platform; the one it replaces moves to history (UNPUBLISHED). */
export async function publishRelease(actor: AdminActor, id: string) {
  const release = await db.appRelease.findUnique({ where: { id } });
  if (!release) throw new AdminError("That release no longer exists.", 404);
  if (release.status === "PUBLISHED") throw new AdminError("That release is already live.");

  // Validated means: the file is really there, at the size we recorded.
  const head = await storage.headObject(release.storageKey);
  if (!head || head.sizeBytes !== release.fileSizeBytes) {
    throw new AdminError("The stored file is missing or doesn't match what was uploaded. Upload it again before publishing.");
  }

  const now = new Date();
  const replaced = await db.$transaction(
    async (tx) => {
      const live = await tx.appRelease.findMany({ where: { platform: release.platform, status: "PUBLISHED", NOT: { id } }, select: { id: true, version: true } });
      if (live.length) {
        await tx.appRelease.updateMany({ where: { id: { in: live.map((r) => r.id) } }, data: { status: "UNPUBLISHED", unpublishedAt: now } });
      }
      await tx.appRelease.update({ where: { id }, data: { status: "PUBLISHED", publishedAt: now, publishedById: actor.id, unpublishedAt: null } });
      return live;
    },
    { isolationLevel: "Serializable" },
  );
  await audit(actor, "app_release.publish", id, { platform: release.platform, version: release.version, replaced: replaced.map((r) => r.version) });
}

/** Takes a live release off the public page. Its record and file stay in the history. */
export async function unpublishRelease(actor: AdminActor, id: string) {
  const result = await db.appRelease.updateMany({ where: { id, status: "PUBLISHED" }, data: { status: "UNPUBLISHED", unpublishedAt: new Date() } });
  if (result.count === 0) throw new AdminError("That release isn't live.");
  const release = await db.appRelease.findUnique({ where: { id }, select: { platform: true, version: true } });
  await audit(actor, "app_release.unpublish", id, { platform: release?.platform ?? null, version: release?.version ?? null });
}

/** Edits the notes (any release) and, for a draft that never went live, the version number. */
export async function updateRelease(actor: AdminActor, id: string, input: { releaseNotes: string | null; version?: string }) {
  const release = await db.appRelease.findUnique({ where: { id } });
  if (!release) throw new AdminError("That release no longer exists.", 404);
  const notes = cleanNotes(input.releaseNotes);
  const data: Prisma.AppReleaseUpdateInput = { releaseNotes: notes };

  if (input.version !== undefined && input.version.trim() !== release.version) {
    if (!releaseTransitions(release.status, release.publishedAt !== null).canEditVersion) {
      throw new AdminError("The version of a release that has been public can't be changed. Upload a new version instead.");
    }
    const version = normalizeVersion(input.version);
    if (!version) throw new AdminError("Enter a version like 1.2.0.");
    const clash = await db.appRelease.findUnique({ where: { platform_version: { platform: release.platform, version } }, select: { id: true } });
    if (clash && clash.id !== id) throw new AdminError(`Version ${version} already exists for this platform.`);
    data.version = version;
  }
  await db.appRelease.update({ where: { id }, data });
  await audit(actor, "app_release.update", id, { platform: release.platform, version: (data.version as string | undefined) ?? release.version, notesChanged: notes !== release.releaseNotes });
}

/** Removes a mistaken upload. Refuses anything that is, or ever was, public: those stay in the history. */
export async function deleteDraftRelease(actor: AdminActor, id: string) {
  const release = await db.appRelease.findUnique({ where: { id } });
  if (!release) throw new AdminError("That release no longer exists.", 404);
  if (!releaseTransitions(release.status, release.publishedAt !== null).canDelete) {
    throw new AdminError("Only a draft that was never published can be deleted. Unpublish a live release to take it down; it stays in the history.");
  }
  const result = await db.appRelease.deleteMany({ where: { id, status: "DRAFT", publishedAt: null } });
  if (result.count === 0) throw new AdminError("That release can't be deleted any more.");
  await storage.deleteObject(release.storageKey).catch((e) => logger.warn("app release: couldn't remove a deleted draft's file", { error: String(e) }));
  await audit(actor, "app_release.delete", id, { platform: release.platform, version: release.version });
}

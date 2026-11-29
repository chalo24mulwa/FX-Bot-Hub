import { invalidateProductCaches } from "@/lib/product-cache";
import { randomUUID } from "crypto";
import { db } from "@/lib/db";
import { storage, validateUpload, type UploadKind } from "@/lib/storage";
import { isProductKey, productKeyPrefix } from "@/lib/storage/product-keys";
import { notifyNewVersion } from "@/features/favorites/notify-favoriters";

export class AssetError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

async function assertOwnedDraftOrRejected(sellerId: string, productId: string) {
  const product = await db.product.findUnique({ where: { id: productId } });
  if (!product || product.sellerId !== sellerId) {
    throw new AssetError("Product not found.", 404);
  }
  return product;
}

export interface PresignInput {
  sellerId: string;
  productId: string;
  kind: UploadKind;
  fileName: string;
  contentType: string;
  sizeBytes: number;
}

export async function presignProductUpload({
  sellerId,
  productId,
  kind,
  fileName,
  contentType,
  sizeBytes,
}: PresignInput) {
  await assertOwnedDraftOrRejected(sellerId, productId);

  const result = validateUpload({ kind, fileName, contentType, sizeBytes });
  if (!result.ok) throw new AssetError(result.error!, 422);

  const safeName = fileName.replace(/[^a-zA-Z0-9._-]/g, "_");
  const storageKey = `${productKeyPrefix(productId, kind)}${randomUUID()}-${safeName}`;
  // Browsers report unreliable MIME types for MetaTrader/Windows files, so those are always stored as
  // opaque bytes (and only ever served as downloads); the client must PUT with the type returned here.
  // Images keep their validated type.
  const storedContentType = kind === "image" ? contentType : "application/octet-stream";
  let uploadUrl: string;
  try {
    uploadUrl = await storage.getSignedUploadUrl(storageKey, storedContentType, 300);
  } catch {
    throw new AssetError("File storage is not available right now. Please try again in a moment.", 503);
  }

  return { uploadUrl, storageKey, contentType: storedContentType };
}

export async function attachImage(sellerId: string, productId: string, storageKey: string, altText?: string) {
  await assertOwnedDraftOrRejected(sellerId, productId);
  const count = await db.productImage.count({ where: { productId } });
  const created = await db.productImage.create({ data: { productId, storageKey, altText, position: count } });
  invalidateProductCaches(); // published pages show the images; drop the cached copies everywhere
  return created;
}

/**
 * Sets a product's cover photo, replacing any existing one. The cover is
 * `ProductImage` position 0 — the row every listing surface (product
 * cards, detail page, cart, dashboards) reads via `images[0]`, so there is
 * exactly one at a time and replacing it is what "change cover" means.
 *
 * The storage key must be one `presignProductUpload()` minted for *this*
 * product's image kind — the attach step otherwise trusts a client-supplied
 * string, and a cover pointing at another product's (or another kind's)
 * object would later be deleted along with this row on replacement.
 */
export async function setCoverImage(sellerId: string, productId: string, storageKey: string, altText?: string) {
  await assertOwnedDraftOrRejected(sellerId, productId);
  if (!isProductKey(productId, "image", storageKey)) {
    throw new AssetError("Invalid cover image upload.", 422);
  }

  const previous = await db.productImage.findMany({ where: { productId }, select: { id: true, storageKey: true } });
  const created = await db.$transaction(async (tx) => {
    await tx.productImage.deleteMany({ where: { productId } });
    return tx.productImage.create({ data: { productId, storageKey, altText, position: 0 } });
  });

  // Best-effort cleanup of the replaced objects — a storage failure here
  // must not fail a replacement that already succeeded in the database.
  for (const old of previous) {
    if (old.storageKey !== storageKey) void storage.deleteObject(old.storageKey).catch(() => undefined);
  }
  invalidateProductCaches();
  return created;
}

export async function attachScreenshot(sellerId: string, productId: string, storageKey: string, caption?: string) {
  await assertOwnedDraftOrRejected(sellerId, productId);
  const count = await db.productScreenshot.count({ where: { productId } });
  const created = await db.productScreenshot.create({ data: { productId, storageKey, caption, position: count } });
  invalidateProductCaches();
  return created;
}

export async function attachDocumentation(
  sellerId: string,
  productId: string,
  input: { title: string; contentMarkdown?: string; storageKey?: string }
) {
  await assertOwnedDraftOrRejected(sellerId, productId);
  const count = await db.productDocumentation.count({ where: { productId } });
  const created = await db.productDocumentation.create({
    data: { productId, position: count, ...input },
  });
  invalidateProductCaches();
  return created;
}

export interface AttachFileInput {
  sellerId: string;
  productId: string;
  version: string;
  changelog?: string;
  platform: "MT4" | "MT5" | "MULTI_PLATFORM";
  fileName: string;
  storageKey: string;
  fileSizeBytes: number;
  checksumSha256: string;
}

// Creates the ProductVersion on first use of a given version string, then
// attaches the file to it — a version can carry more than one file (e.g.
// separate MT4/MT5 builds).
export async function attachProductFile(input: AttachFileInput) {
  const product = await assertOwnedDraftOrRejected(input.sellerId, input.productId);

  const existing = await db.productVersion.findUnique({
    where: { productId_version: { productId: input.productId, version: input.version } },
  });

  const productVersion = existing
    ? await db.productVersion.update({
        where: { id: existing.id },
        data: { changelog: input.changelog },
      })
    : await db.productVersion.create({
        data: { productId: input.productId, version: input.version, changelog: input.changelog },
      });

  if (!existing && product.status === "PUBLISHED") {
    void notifyNewVersion(product.id, product.name, product.slug, input.version);
  }

  const file = await db.productFile.create({
    data: {
      productVersionId: productVersion.id,
      platform: input.platform,
      fileName: input.fileName,
      storageKey: input.storageKey,
      fileSizeBytes: input.fileSizeBytes,
      checksumSha256: input.checksumSha256,
    },
  });
  invalidateProductCaches(); // the product page lists versions/files
  return file;
}

export async function listProductAssets(sellerId: string, productId: string) {
  await assertOwnedDraftOrRejected(sellerId, productId);
  const [images, screenshots, documentation, versions] = await Promise.all([
    db.productImage.findMany({ where: { productId }, orderBy: { position: "asc" } }),
    db.productScreenshot.findMany({ where: { productId }, orderBy: { position: "asc" } }),
    db.productDocumentation.findMany({ where: { productId }, orderBy: { position: "asc" } }),
    db.productVersion.findMany({ where: { productId }, orderBy: { createdAt: "desc" }, include: { files: true } }),
  ]);
  return { images, screenshots, documentation, versions };
}

-- CreateEnum
CREATE TYPE "AppPlatform" AS ENUM ('WINDOWS', 'ANDROID');

-- CreateEnum
CREATE TYPE "AppReleaseStatus" AS ENUM ('DRAFT', 'PUBLISHED', 'UNPUBLISHED');

-- CreateTable
CREATE TABLE "app_releases" (
    "id" TEXT NOT NULL,
    "platform" "AppPlatform" NOT NULL,
    "version" TEXT NOT NULL,
    "releaseNotes" TEXT,
    "status" "AppReleaseStatus" NOT NULL DEFAULT 'DRAFT',
    "storageKey" TEXT NOT NULL,
    "fileName" TEXT NOT NULL,
    "fileSizeBytes" INTEGER NOT NULL,
    "sha256" TEXT NOT NULL,
    "contentType" TEXT NOT NULL,
    "uploadedById" TEXT,
    "publishedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "publishedAt" TIMESTAMP(3),
    "unpublishedAt" TIMESTAMP(3),

    CONSTRAINT "app_releases_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "app_releases_storageKey_key" ON "app_releases"("storageKey");

-- CreateIndex
CREATE INDEX "app_releases_platform_status_publishedAt_idx" ON "app_releases"("platform", "status", "publishedAt");

-- CreateIndex
CREATE UNIQUE INDEX "app_releases_platform_version_key" ON "app_releases"("platform", "version");

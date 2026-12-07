import { NextResponse } from "next/server";
import { requirePermission, withAuthorization } from "@/lib/authorization";
import { db } from "@/lib/db";
import { serveReleaseFile } from "@/features/app-downloads/serve";

// An administrator's own download of any release, draft or history included (to test a build before publishing it).
// Never public: the permission is re-checked on every request.

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const guarded = await withAuthorization(() => requirePermission("app_release:manage"));
  if (guarded instanceof NextResponse) return guarded;
  const { id } = await params;
  const release = await db.appRelease.findUnique({ where: { id }, select: { platform: true, version: true, storageKey: true, fileName: true, sha256: true } });
  if (!release) return NextResponse.json({ error: "Not found." }, { status: 404 });
  return serveReleaseFile(release, request, "private, no-store");
}

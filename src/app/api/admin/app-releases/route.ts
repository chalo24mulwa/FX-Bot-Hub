import { NextRequest, NextResponse } from "next/server";
import { requirePermission, withAuthorization } from "@/lib/authorization";
import { assertSameOrigin } from "@/lib/security/csrf";
import { checkRateLimit } from "@/lib/security/rate-limit";
import { logger } from "@/lib/logger";
import { AdminError, requestIp } from "@/features/admin/core";
import { createRelease } from "@/features/app-downloads/service";
import { MAX_APP_FILE_BYTES, isAppPlatform } from "@/lib/apps/releases";

// Upload of an installer/APK from /admin/app-downloads. A route handler rather than a Server Action because the file is
// larger than a Server Action's 1 MB body limit. Order matters: same-origin check, then the permission (administrators
// only, re-checked here whatever the page showed), then a rate limit, and only then is the body read. The file is validated
// by its bytes and stored as a DRAFT under a new key — it never touches a build that is live.

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const text = (form: FormData, key: string) => {
  const v = form.get(key);
  return typeof v === "string" ? v : "";
};

export async function POST(request: NextRequest) {
  const guarded = await withAuthorization(async () => {
    assertSameOrigin(request);
    const session = await requirePermission("app_release:manage");
    await checkRateLimit(session.user.id, { bucket: "app-release-upload", limit: 30, windowSeconds: 3600 });
    return session;
  });
  if (guarded instanceof NextResponse) return guarded;
  const session = guarded;

  // Refuse an oversized body before buffering it (the length is the client's claim; checkAppFile re-checks the real size).
  const declared = Number(request.headers.get("content-length") ?? "0");
  if (declared > MAX_APP_FILE_BYTES + 1024 * 1024) {
    return NextResponse.json({ error: `That file is larger than the ${MAX_APP_FILE_BYTES / 1024 / 1024} MB limit.` }, { status: 413 });
  }

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return NextResponse.json({ error: "The upload couldn't be read. Please try again." }, { status: 400 });
  }

  const platform = text(form, "platform");
  const file = form.get("file");
  if (!isAppPlatform(platform)) return NextResponse.json({ error: "Choose Windows or Android." }, { status: 400 });
  if (!(file instanceof File) || file.size === 0) return NextResponse.json({ error: "Choose the file to upload." }, { status: 400 });

  try {
    const release = await createRelease(
      { id: session.user.id, role: session.user.role, adminRoles: session.user.adminRoles ?? [], ipAddress: await requestIp() },
      {
        platform,
        version: text(form, "version"),
        releaseNotes: text(form, "releaseNotes"),
        fileName: file.name,
        mimeType: file.type,
        bytes: new Uint8Array(await file.arrayBuffer()),
      },
    );
    return NextResponse.json({ ok: true, id: release.id, version: release.version, status: release.status }, { status: 201 });
  } catch (err) {
    if (err instanceof AdminError) return NextResponse.json({ error: err.message }, { status: err.status });
    logger.error("app release upload failed", { error: err instanceof Error ? err.message : String(err) });
    return NextResponse.json({ error: "The upload failed. Please try again." }, { status: 500 });
  }
}

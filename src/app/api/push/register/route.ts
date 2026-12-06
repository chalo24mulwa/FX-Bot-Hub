import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireSession, withAuthorization } from "@/lib/authorization";
import { assertSameOrigin } from "@/lib/security/csrf";
import { checkRateLimit, clientIp } from "@/lib/security/rate-limit";
import { db } from "@/lib/db";

// Called by the Android/Windows app (from inside its WebView, so the normal session cookie applies) once the person has
// allowed notifications. Additive: nothing else in the site reads or depends on it.
const bodySchema = z.object({
  token: z.string().min(20).max(4096),
  platform: z.enum(["ANDROID", "WINDOWS"]),
});

export async function POST(request: NextRequest) {
  return withAuthorization(async () => {
    assertSameOrigin(request);
    const session = await requireSession();
    await checkRateLimit(session.user.id, { bucket: "push:register", limit: 30, windowSeconds: 3600 });
    const { token, platform } = bodySchema.parse(await request.json());
    // A token identifies one installed app; if the phone is passed to someone else it moves to whoever is signed in now.
    await db.pushDevice.upsert({
      where: { token },
      create: { userId: session.user.id, token, platform },
      update: { userId: session.user.id, platform, lastSeenAt: new Date() },
    });
    return NextResponse.json({ ok: true }, { status: 201 });
  });
}

/**
 * Signing out of the app: stop pushing to this device. Deliberately needs no session (the person has just signed out) — the
 * token itself, a long random value only this device knows, is the proof, and removing a device is never harmful.
 */
export async function DELETE(request: NextRequest) {
  return withAuthorization(async () => {
    assertSameOrigin(request);
    await checkRateLimit(clientIp(request), { bucket: "push:unregister", limit: 60, windowSeconds: 3600 });
    const { token } = z.object({ token: z.string().min(20).max(4096) }).parse(await request.json());
    await db.pushDevice.deleteMany({ where: { token } });
    return NextResponse.json({ ok: true });
  });
}

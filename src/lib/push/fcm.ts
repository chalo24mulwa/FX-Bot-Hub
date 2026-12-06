import { db } from "@/lib/db";
import { env } from "@/lib/env";
import { logger } from "@/lib/logger";
import { buildFcmMessage, buildServiceAccountJwt, isDeadTokenResponse, parseServiceAccount, type PushPayload } from "./fcm-mapping";

/**
 * Push delivery to the apps through Firebase Cloud Messaging (HTTP v1). Entirely inert until FCM_SERVICE_ACCOUNT_JSON is set —
 * with it unset `sendPushToUser` returns before touching the database, so notifications cost exactly what they did before apps.
 * Fire-and-forget by contract: it never throws and callers must not await it on a critical path.
 */

let cachedToken: { value: string; expiresAt: number } | null = null;

async function accessToken(): Promise<{ token: string; projectId: string } | null> {
  const account = parseServiceAccount(env.FCM_SERVICE_ACCOUNT_JSON);
  if (!account) return null;
  const now = Math.floor(Date.now() / 1000);
  if (cachedToken && cachedToken.expiresAt - 60 > now) return { token: cachedToken.value, projectId: account.projectId };

  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: buildServiceAccountJwt(account, now) }),
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) throw new Error(`FCM token request failed (${res.status})`);
  const data = (await res.json()) as { access_token?: string; expires_in?: number };
  if (!data.access_token) throw new Error("FCM token response had no access_token");
  cachedToken = { value: data.access_token, expiresAt: now + (data.expires_in ?? 3600) };
  return { token: data.access_token, projectId: account.projectId };
}

export function pushConfigured(): boolean {
  return parseServiceAccount(env.FCM_SERVICE_ACCOUNT_JSON) !== null;
}

export async function sendPushToUser(userId: string, payload: PushPayload): Promise<void> {
  try {
    if (!pushConfigured()) return;
    const devices = await db.pushDevice.findMany({ where: { userId }, select: { id: true, token: true }, take: 10 });
    if (devices.length === 0) return;
    const auth = await accessToken();
    if (!auth) return;

    const dead: string[] = [];
    await Promise.all(
      devices.map(async (device) => {
        const res = await fetch(`https://fcm.googleapis.com/v1/projects/${auth.projectId}/messages:send`, {
          method: "POST",
          headers: { Authorization: `Bearer ${auth.token}`, "Content-Type": "application/json" },
          body: JSON.stringify(buildFcmMessage(device.token, payload)),
          signal: AbortSignal.timeout(8000),
        });
        if (res.ok) return;
        const body = await res.text().catch(() => "");
        if (isDeadTokenResponse(res.status, body)) dead.push(device.id);
        else logger.warn("push.send_failed", { status: res.status });
      }),
    );
    if (dead.length > 0) await db.pushDevice.deleteMany({ where: { id: { in: dead } } });
  } catch (err) {
    logger.warn("push.error", { message: err instanceof Error ? err.message : String(err) });
  }
}

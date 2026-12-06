import { createSign } from "node:crypto";

// Pure parts of the Firebase Cloud Messaging (HTTP v1) sender — kept free of the environment and the database so they can be
// unit-tested. The I/O shell is fcm.ts. See docs/APPS.md ("Push notifications").

export interface ServiceAccount {
  projectId: string;
  clientEmail: string;
  privateKey: string;
}

/** Reads the Firebase service-account JSON (raw or base64) from an env value; null if it is missing or malformed. */
export function parseServiceAccount(raw: string | undefined): ServiceAccount | null {
  if (!raw?.trim()) return null;
  const text = raw.trim().startsWith("{") ? raw.trim() : Buffer.from(raw.trim(), "base64").toString("utf8");
  try {
    const data = JSON.parse(text) as { project_id?: unknown; client_email?: unknown; private_key?: unknown };
    if (typeof data.project_id !== "string" || typeof data.client_email !== "string" || typeof data.private_key !== "string") return null;
    // Env files turn the key's newlines into literal "\n" sequences.
    return { projectId: data.project_id, clientEmail: data.client_email, privateKey: data.private_key.replace(/\\n/g, "\n") };
  } catch {
    return null;
  }
}

const b64url = (input: Buffer | string) => Buffer.from(input).toString("base64url");

/** The signed assertion exchanged at Google's token endpoint for a short-lived access token (scope: send FCM messages). */
export function buildServiceAccountJwt(account: ServiceAccount, nowSeconds: number): string {
  const header = b64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claims = b64url(
    JSON.stringify({
      iss: account.clientEmail,
      scope: "https://www.googleapis.com/auth/firebase.messaging",
      aud: "https://oauth2.googleapis.com/token",
      iat: nowSeconds,
      exp: nowSeconds + 3600,
    }),
  );
  const signature = createSign("RSA-SHA256").update(`${header}.${claims}`).sign(account.privateKey);
  return `${header}.${claims}.${b64url(signature)}`;
}

export interface PushPayload {
  title: string;
  body?: string;
  /** Same-site path to open when the notification is tapped. */
  link?: string;
}

/** Only same-site paths may ride along as the tap target — never an absolute URL. */
export function safePushLink(link: string | undefined): string | undefined {
  return link && link.startsWith("/") && !link.startsWith("//") && !link.includes("\\") ? link : undefined;
}

export function buildFcmMessage(token: string, payload: PushPayload) {
  const link = safePushLink(payload.link);
  return {
    message: {
      token,
      notification: { title: payload.title.slice(0, 120), ...(payload.body ? { body: payload.body.slice(0, 300) } : {}) },
      ...(link ? { data: { link } } : {}),
      android: { priority: "HIGH" as const },
    },
  };
}

/** FCM reports a token that will never work again (app uninstalled, token rotated) as 404 / 400 INVALID_ARGUMENT. */
export function isDeadTokenResponse(status: number, body: string): boolean {
  if (status === 404) return true;
  return status === 400 && /UNREGISTERED|INVALID_ARGUMENT|registration token/i.test(body);
}

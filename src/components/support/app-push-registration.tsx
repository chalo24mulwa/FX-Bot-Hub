"use client";

import { useEffect, useRef } from "react";
import { useSession } from "next-auth/react";
import { isNuruApp } from "@/components/auth/app-handoff-client";

// Registers the installed Android app for push notifications once someone is signed in, and forgets the device when they
// sign out. Does nothing in a normal browser. The native bridge (window.Capacitor) is injected into the page by the app
// itself, so the website bundles no Capacitor code. The server half is /api/push/register + src/lib/push/fcm.ts.

const TOKEN_KEY = "nuru:push-token";

interface PushPlugin {
  checkPermissions(): Promise<{ receive: string }>;
  requestPermissions(): Promise<{ receive: string }>;
  register(): Promise<void>;
  addListener(event: string, handler: (data: never) => void): Promise<unknown>;
}
interface CapacitorGlobal {
  isNativePlatform?: () => boolean;
  getPlatform?: () => string;
  Plugins?: { PushNotifications?: PushPlugin };
}

function post(method: "POST" | "DELETE", body: unknown) {
  return fetch("/api/push/register", { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).catch(() => undefined);
}

export function AppPushRegistration() {
  const { status } = useSession();
  const listening = useRef(false);

  useEffect(() => {
    if (!isNuruApp()) return;
    const cap = (window as unknown as { Capacitor?: CapacitorGlobal }).Capacitor;
    const push = cap?.Plugins?.PushNotifications;
    if (!cap?.isNativePlatform?.() || !push) return;

    if (status === "unauthenticated") {
      const old = localStorage.getItem(TOKEN_KEY);
      if (old) {
        localStorage.removeItem(TOKEN_KEY);
        void post("DELETE", { token: old });
      }
      return;
    }
    if (status !== "authenticated") return;

    void (async () => {
      try {
        if (!listening.current) {
          listening.current = true;
          await push.addListener("registration", ((t: { value: string }) => {
            localStorage.setItem(TOKEN_KEY, t.value);
            void post("POST", { token: t.value, platform: "ANDROID" });
          }) as never);
          await push.addListener("pushNotificationActionPerformed", ((a: { notification?: { data?: { link?: string } } }) => {
            const link = a.notification?.data?.link;
            // Only same-site paths — never an absolute URL from a notification payload.
            if (link && link.startsWith("/") && !link.startsWith("//") && !link.includes("\\")) window.location.assign(link);
          }) as never);
        }
        let perm = await push.checkPermissions();
        if (perm.receive === "prompt") perm = await push.requestPermissions();
        if (perm.receive === "granted") await push.register();
      } catch {
        // Push isn't set up in this build (no Firebase config) or the person declined — the app works fine without it.
      }
    })();
  }, [status]);

  return null;
}

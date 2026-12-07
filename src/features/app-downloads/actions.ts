"use server";

import { revalidatePath } from "next/cache";
import { runAdminAction } from "@/features/admin/core";
import { deleteDraftRelease, publishRelease, unpublishRelease, updateRelease } from "./service";

// Server Actions for /admin/app-downloads (upload itself is the route handler in api/admin/app-releases). Each re-checks
// `app_release:manage` on the server — the page that rendered the button is never the guard — and is rate-limited per admin.

const RATE = { bucket: "app-release-admin", limit: 120, windowSeconds: 300 };

function refresh() {
  revalidatePath("/download");
  revalidatePath("/admin/app-downloads");
  revalidatePath("/sitemap.xml");
}

const validId = (id: unknown): string => {
  if (typeof id !== "string" || !/^[A-Za-z0-9_-]{8,64}$/.test(id)) throw new Error("bad id");
  return id;
};

export async function publishReleaseAction(id: string) {
  const result = await runAdminAction("app_release:manage", async (actor) => {
    await publishRelease(actor, validId(id));
    return {};
  }, { rateLimit: RATE });
  refresh();
  return result;
}

export async function unpublishReleaseAction(id: string) {
  const result = await runAdminAction("app_release:manage", async (actor) => {
    await unpublishRelease(actor, validId(id));
    return {};
  }, { rateLimit: RATE });
  refresh();
  return result;
}

export async function updateReleaseAction(id: string, input: { releaseNotes: string; version?: string }) {
  const result = await runAdminAction("app_release:manage", async (actor) => {
    await updateRelease(actor, validId(id), { releaseNotes: String(input.releaseNotes ?? ""), version: input.version });
    return {};
  }, { rateLimit: RATE });
  refresh();
  return result;
}

export async function deleteDraftReleaseAction(id: string) {
  const result = await runAdminAction("app_release:manage", async (actor) => {
    await deleteDraftRelease(actor, validId(id));
    return {};
  }, { rateLimit: RATE });
  refresh();
  return result;
}

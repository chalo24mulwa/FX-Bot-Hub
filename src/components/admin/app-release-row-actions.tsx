"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { deleteDraftReleaseAction, publishReleaseAction, unpublishReleaseAction, updateReleaseAction } from "@/features/app-downloads/actions";

const btn =
  "rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-800 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500";
const primary =
  "rounded-md bg-emerald-700 px-2.5 py-1 text-xs font-medium text-white hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500";

type Confirming = "publish" | "unpublish" | "delete" | null;

interface Props {
  id: string;
  version: string;
  platformLabel: string;
  status: "DRAFT" | "PUBLISHED" | "UNPUBLISHED";
  notes: string;
  canPublish: boolean;
  canUnpublish: boolean;
  canDelete: boolean;
  canEditVersion: boolean;
  /** Version of the build that is live now for this platform (publishing another one replaces it). */
  liveVersion: string | null;
}

/** Publish / unpublish / delete-draft / edit-notes for one release. Each asks to confirm first and re-checks permission on the server. */
export function AppReleaseRowActions({ id, version, platformLabel, status, notes, canPublish, canUnpublish, canDelete, canEditVersion, liveVersion }: Props) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<Confirming>(null);
  const [editing, setEditing] = useState(false);
  const [draftNotes, setDraftNotes] = useState(notes);
  const [draftVersion, setDraftVersion] = useState(version);

  const run = (task: () => Promise<{ ok: boolean; error?: string }>) =>
    startTransition(async () => {
      setError(null);
      const result = await task();
      if (!result.ok) return setError(result.error ?? "That didn't work. Please try again.");
      setConfirming(null);
      setEditing(false);
      router.refresh();
    });

  const message =
    confirming === "publish"
      ? liveVersion && liveVersion !== version
        ? `Publish ${version}? It replaces ${liveVersion} on the public page; ${liveVersion} moves to the history.`
        : `Publish ${version}? It becomes the ${platformLabel} download on the public page.`
      : confirming === "unpublish"
        ? `Unpublish ${version}? The ${platformLabel} download disappears from the public page until a release is published.`
        : confirming === "delete"
          ? `Delete the draft ${version} and its file? This can't be undone.`
          : "";

  return (
    <div className="flex flex-col items-end gap-1.5">
      {confirming ? (
        <div role="group" aria-label={`Confirm for ${platformLabel} ${version}`} className="max-w-xs rounded-md border border-amber-200 bg-amber-50 p-2 text-right text-xs text-amber-900">
          <p>{message}</p>
          <div className="mt-2 flex justify-end gap-1.5">
            <button type="button" className={btn} onClick={() => setConfirming(null)} disabled={pending}>Cancel</button>
            <button
              type="button"
              className={confirming === "delete" ? "rounded-md bg-red-700 px-2.5 py-1 text-xs font-medium text-white hover:bg-red-800 disabled:opacity-40" : primary}
              disabled={pending}
              onClick={() =>
                run(() => (confirming === "publish" ? publishReleaseAction(id) : confirming === "unpublish" ? unpublishReleaseAction(id) : deleteDraftReleaseAction(id)))
              }
            >
              {pending ? "Working…" : `Confirm ${confirming}`}
            </button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-end gap-1.5">
          {canPublish && (
            <button type="button" className={primary} onClick={() => setConfirming("publish")} disabled={pending}>
              {status === "UNPUBLISHED" ? "Republish" : "Publish"}
            </button>
          )}
          {canUnpublish && (
            <button type="button" className={btn} onClick={() => setConfirming("unpublish")} disabled={pending}>Unpublish</button>
          )}
          <a className={btn} href={`/api/admin/app-releases/${id}/file`} download>Download file</a>
          <button type="button" className={btn} onClick={() => setEditing((v) => !v)} aria-expanded={editing}>Edit</button>
          {canDelete && (
            <button type="button" className={btn} onClick={() => setConfirming("delete")} disabled={pending}>Delete draft</button>
          )}
        </div>
      )}

      {editing && (
        <form
          className="mt-1 w-full max-w-sm space-y-2 rounded-md border border-slate-200 bg-slate-50 p-3 text-left"
          onSubmit={(e) => {
            e.preventDefault();
            run(() => updateReleaseAction(id, { releaseNotes: draftNotes, version: canEditVersion ? draftVersion : undefined }));
          }}
        >
          {canEditVersion && (
            <div>
              <label htmlFor={`v-${id}`} className="block text-xs font-medium text-slate-700">Version</label>
              <input id={`v-${id}`} value={draftVersion} onChange={(e) => setDraftVersion(e.target.value)} maxLength={32} className="mt-1 w-full rounded-md border border-slate-300 px-2 py-1 text-sm" />
            </div>
          )}
          <div>
            <label htmlFor={`n-${id}`} className="block text-xs font-medium text-slate-700">Release notes</label>
            <textarea id={`n-${id}`} value={draftNotes} onChange={(e) => setDraftNotes(e.target.value)} rows={4} maxLength={4000} className="mt-1 w-full rounded-md border border-slate-300 px-2 py-1 text-sm" />
          </div>
          <div className="flex justify-end gap-1.5">
            <button type="button" className={btn} onClick={() => setEditing(false)}>Cancel</button>
            <button type="submit" className={primary} disabled={pending}>{pending ? "Saving…" : "Save"}</button>
          </div>
        </form>
      )}
      {error && <p role="alert" className="max-w-xs text-right text-xs text-red-700">{error}</p>}
    </div>
  );
}

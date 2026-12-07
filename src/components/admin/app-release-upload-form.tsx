"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { MAX_APP_FILE_BYTES, PLATFORM_LABELS, PLATFORM_SPECS, fileExtensionOf, type AppPlatformKey } from "@/lib/apps/releases";

const field =
  "w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500";

/**
 * Upload a build as a DRAFT. Posts multipart to /api/admin/app-releases (a route handler: the file is far larger than a
 * Server Action allows) with XMLHttpRequest so a real progress bar can be shown. The browser check is a convenience only;
 * the server validates the file's actual bytes.
 */
export function AppReleaseUploadForm() {
  const router = useRouter();
  const fileInput = useRef<HTMLInputElement>(null);
  const [platform, setPlatform] = useState<AppPlatformKey>("WINDOWS");
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  const accept = PLATFORM_SPECS[platform].extensions.join(",");

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setDone(null);
    const form = event.currentTarget;
    const data = new FormData(form);
    const file = fileInput.current?.files?.[0];
    if (!file) return setError("Choose the file to upload.");
    if (!PLATFORM_SPECS[platform].extensions.includes(fileExtensionOf(file.name))) {
      return setError(`A ${PLATFORM_LABELS[platform]} release must be a ${PLATFORM_SPECS[platform].extensions.join(" or ")} file.`);
    }
    if (file.size > MAX_APP_FILE_BYTES) return setError(`That file is larger than ${MAX_APP_FILE_BYTES / 1024 / 1024} MB.`);

    const xhr = new XMLHttpRequest();
    xhr.open("POST", "/api/admin/app-releases");
    xhr.upload.onprogress = (e) => e.lengthComputable && setProgress(Math.round((e.loaded / e.total) * 100));
    xhr.onerror = () => {
      setProgress(null);
      setError("The upload was interrupted. Check your connection and try again.");
    };
    xhr.onload = () => {
      setProgress(null);
      let body: { error?: string; version?: string } = {};
      try {
        body = JSON.parse(xhr.responseText);
      } catch {
        /* non-JSON answer from a proxy */
      }
      if (xhr.status >= 200 && xhr.status < 300) {
        setDone(`Version ${body.version ?? ""} uploaded as a draft. Publish it below when you're ready.`);
        form.reset();
        setPlatform("WINDOWS");
        router.refresh();
      } else {
        setError(body.error ?? `The upload failed (${xhr.status}). Please try again.`);
      }
    };
    setProgress(0);
    xhr.send(data);
  }

  const uploading = progress !== null;

  return (
    <form onSubmit={submit} className="rounded-lg border border-slate-200 bg-white p-4 sm:p-5" aria-labelledby="upload-heading">
      <h2 id="upload-heading" className="text-lg font-semibold text-slate-900">Upload a new build</h2>
      <p className="mt-1 text-sm text-slate-600">
        An upload is saved as a <strong>draft</strong>: it is checked and stored under its own address, so it can&apos;t replace the build that&apos;s live. Nothing is public until you publish it.
      </p>

      <div className="mt-4 grid gap-4 sm:grid-cols-3">
        <div>
          <label htmlFor="platform" className="mb-1 block text-sm font-medium text-slate-800">Platform</label>
          <select id="platform" name="platform" value={platform} onChange={(e) => setPlatform(e.target.value as AppPlatformKey)} className={field} disabled={uploading}>
            <option value="WINDOWS">Windows installer (.exe / .msi)</option>
            <option value="ANDROID">Android APK (.apk)</option>
          </select>
        </div>
        <div>
          <label htmlFor="version" className="mb-1 block text-sm font-medium text-slate-800">Version number</label>
          <input id="version" name="version" required maxLength={32} placeholder="e.g. 1.0.1" className={field} disabled={uploading} autoComplete="off" />
        </div>
        <div>
          <label htmlFor="file" className="mb-1 block text-sm font-medium text-slate-800">File</label>
          <input id="file" name="file" ref={fileInput} type="file" required accept={accept} className={`${field} file:mr-3 file:rounded file:border-0 file:bg-slate-100 file:px-3 file:py-1 file:text-sm`} disabled={uploading} />
        </div>
      </div>

      <div className="mt-4">
        <label htmlFor="releaseNotes" className="mb-1 block text-sm font-medium text-slate-800">Release notes <span className="font-normal text-slate-500">(shown to visitors, optional)</span></label>
        <textarea id="releaseNotes" name="releaseNotes" rows={3} maxLength={4000} className={field} disabled={uploading} placeholder="What changed in this version" />
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-3">
        <button type="submit" disabled={uploading} className="rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500">
          {uploading ? "Uploading…" : "Upload as draft"}
        </button>
        {uploading && (
          <div className="flex min-w-[10rem] flex-1 items-center gap-2" role="progressbar" aria-label="Upload progress" aria-valuenow={progress ?? 0} aria-valuemin={0} aria-valuemax={100}>
            <div className="h-2 flex-1 overflow-hidden rounded-full bg-slate-200">
              <div className="h-full bg-emerald-600 transition-[width]" style={{ width: `${progress}%` }} />
            </div>
            <span className="text-xs tabular-nums text-slate-600">{progress}%</span>
          </div>
        )}
      </div>
      {error && <p role="alert" className="mt-3 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">{error}</p>}
      {done && <p role="status" className="mt-3 rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-800">{done}</p>}
    </form>
  );
}

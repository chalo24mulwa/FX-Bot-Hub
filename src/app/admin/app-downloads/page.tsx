import Link from "next/link";
import { requireAdminPage } from "@/features/admin/viewer";
import { listReleasesForAdmin, type AdminReleaseRow } from "@/features/app-downloads/queries";
import { AppReleaseUploadForm } from "@/components/admin/app-release-upload-form";
import { AppReleaseRowActions } from "@/components/admin/app-release-row-actions";
import { APP_PLATFORMS, PLATFORM_LABELS, compareVersions, downloadPathFor, formatFileSize, formatReleaseDateTime, releaseTransitions } from "@/lib/apps/releases";
import { cn } from "@/lib/utils";

export const dynamic = "force-dynamic";

const STATUS_STYLES: Record<AdminReleaseRow["status"], string> = {
  PUBLISHED: "border-emerald-200 bg-emerald-50 text-emerald-800",
  DRAFT: "border-slate-200 bg-slate-50 text-slate-700",
  UNPUBLISHED: "border-amber-200 bg-amber-50 text-amber-800",
};
const STATUS_LABELS: Record<AdminReleaseRow["status"], string> = { PUBLISHED: "Live", DRAFT: "Draft", UNPUBLISHED: "Previous" };

export default async function AdminAppDownloadsPage() {
  await requireAdminPage("app_release:manage");
  const releases = await listReleasesForAdmin();

  return (
    <div>
      <div>
        <h1 className="text-2xl font-semibold text-slate-900">App Downloads</h1>
        <p className="mt-1 max-w-2xl text-sm text-slate-600">
          The Windows installer and Android APK offered at <Link href="/download" className="text-blue-600 hover:underline">/download</Link>. Visitors always get the build that is <strong>Live</strong> for each platform, at a link that never changes; earlier versions stay here in the history. Times are East Africa Time (EAT).
        </p>
      </div>

      <section aria-label="Live builds" className="mt-6 grid gap-4 md:grid-cols-2">
        {APP_PLATFORMS.map((platform) => {
          const live = releases.find((r) => r.platform === platform && r.status === "PUBLISHED");
          return (
            <div key={platform} className="rounded-lg border border-slate-200 bg-white p-4">
              <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-500">{PLATFORM_LABELS[platform]}</h2>
              {live ? (
                <>
                  <p className="mt-1 text-lg font-semibold text-slate-900">Version {live.version}</p>
                  <p className="text-sm text-slate-600">
                    Uploaded {formatReleaseDateTime(live.createdAt)}{live.uploadedBy ? ` by ${live.uploadedBy}` : ""} · {formatFileSize(live.fileSizeBytes)}
                  </p>
                  <p className="mt-2 text-xs text-slate-500">
                    Public link: <a href={downloadPathFor(platform)} className="font-mono text-blue-600 hover:underline">{downloadPathFor(platform)}</a>
                  </p>
                </>
              ) : (
                <p className="mt-1 text-sm text-slate-600">Nothing published. Visitors see &ldquo;not available yet&rdquo; and no download button.</p>
              )}
            </div>
          );
        })}
      </section>

      <div className="mt-6">
        <AppReleaseUploadForm />
      </div>

      <section aria-labelledby="history-heading" className="mt-8">
        <h2 id="history-heading" className="text-lg font-semibold text-slate-900">Releases</h2>
        {releases.length === 0 ? (
          <p className="mt-3 rounded-lg border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-600">
            No builds uploaded yet. Upload the first one above — it stays a draft until you publish it.
          </p>
        ) : (
          <div className="mt-3 overflow-x-auto rounded-lg border border-slate-200 bg-white">
            <table className="w-full min-w-[56rem] text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                <tr>
                  <th scope="col" className="px-4 py-3">Platform</th>
                  <th scope="col" className="px-4 py-3">Version</th>
                  <th scope="col" className="px-4 py-3">Status</th>
                  <th scope="col" className="px-4 py-3">Uploaded (EAT)</th>
                  <th scope="col" className="px-4 py-3">File</th>
                  <th scope="col" className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {[...releases]
                  .sort((a, b) => (a.platform === b.platform ? compareVersions(b.version, a.version) || b.createdAt.getTime() - a.createdAt.getTime() : a.platform.localeCompare(b.platform)))
                  .map((r) => {
                    const t = releaseTransitions(r.status, r.publishedAt !== null);
                    const live = releases.find((x) => x.platform === r.platform && x.status === "PUBLISHED");
                    return (
                      <tr key={r.id} className="align-top" data-release={`${r.platform}-${r.version}`}>
                        <td className="px-4 py-3 font-medium text-slate-900">{PLATFORM_LABELS[r.platform]}</td>
                        <td className="px-4 py-3 font-mono text-slate-900">{r.version}</td>
                        <td className="px-4 py-3">
                          <span className={cn("inline-block rounded-full border px-2 py-0.5 text-xs font-medium", STATUS_STYLES[r.status])}>{STATUS_LABELS[r.status]}</span>
                          {r.publishedAt && (
                            <p className="mt-1 text-xs text-slate-500">
                              {r.status === "PUBLISHED" ? "Published" : "Was published"} {formatReleaseDateTime(r.publishedAt)}
                              {r.publishedBy ? ` by ${r.publishedBy}` : ""}
                            </p>
                          )}
                          {r.unpublishedAt && r.status === "UNPUBLISHED" && <p className="text-xs text-slate-500">Taken down {formatReleaseDateTime(r.unpublishedAt)}</p>}
                        </td>
                        <td className="px-4 py-3 text-slate-700">
                          {formatReleaseDateTime(r.createdAt)}
                          <p className="text-xs text-slate-500">{r.uploadedBy ? `by ${r.uploadedBy}` : "uploader unknown"}</p>
                        </td>
                        <td className="px-4 py-3 text-slate-700">
                          <p className="break-all">{r.fileName}</p>
                          <p className="text-xs text-slate-500">{formatFileSize(r.fileSizeBytes)}</p>
                          <p className="break-all font-mono text-[11px] text-slate-400" title="SHA-256">{r.sha256.slice(0, 16)}…</p>
                          {r.releaseNotes && <p className="mt-1 max-w-xs whitespace-pre-line text-xs text-slate-600">{r.releaseNotes}</p>}
                        </td>
                        <td className="px-4 py-3">
                          <AppReleaseRowActions
                            id={r.id}
                            version={r.version}
                            platformLabel={PLATFORM_LABELS[r.platform]}
                            status={r.status}
                            notes={r.releaseNotes ?? ""}
                            canPublish={t.canPublish}
                            canUnpublish={t.canUnpublish}
                            canDelete={t.canDelete}
                            canEditVersion={t.canEditVersion}
                            liveVersion={live?.version ?? null}
                          />
                        </td>
                      </tr>
                    );
                  })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

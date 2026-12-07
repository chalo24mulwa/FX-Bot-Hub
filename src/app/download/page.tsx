import type { Metadata } from "next";
import type { ReactNode } from "react";
import { headers } from "next/headers";
import { Download, Monitor, ShieldCheck, Smartphone } from "lucide-react";
import { pageMetadata } from "@/lib/seo/site";
import { getPublishedReleases, type PublishedRelease } from "@/features/app-downloads/queries";
import { appPlatformFromUserAgent, appVersionFromUserAgent } from "@/lib/apps/user-agent";
import { downloadPathFor, formatFileSize, formatReleaseDateTime, type AppPlatformKey } from "@/lib/apps/releases";

const PATH = "/download";

export const metadata: Metadata = pageMetadata({
  title: "Download Nuru Markets Apps for Windows and Android",
  description: "Download the Nuru Markets app for Windows (64-bit) or Android. Each download shows its version, upload date and file size.",
  path: PATH,
});

// The latest published build per platform comes from the admin's releases (/admin/app-downloads), never from a hard-coded
// file. A platform with nothing published shows "not available yet" and no download button. It reads the request's user agent
// (to reword the page inside the apps themselves), so it renders per request. The release data is read straight from the database (not cached), so a publish shows at once.
export const dynamic = "force-dynamic";

const CARD = "rounded-xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6";
const BUTTON =
  "inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-emerald-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 focus-visible:ring-offset-2";

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">{label}</dt>
      <dd className="mt-0.5 text-sm font-medium text-slate-900">{children}</dd>
    </div>
  );
}

function Facts({ release, requirement }: { release: PublishedRelease; requirement: string }) {
  return (
    <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-4">
      <Fact label="Version"><span data-testid={`version-${release.platform}`}>{release.version}</span></Fact>
      <Fact label="Uploaded"><span data-testid={`uploaded-${release.platform}`}>{formatReleaseDateTime(release.uploadedAt)}</span></Fact>
      <Fact label="File size">{formatFileSize(release.fileSizeBytes)}</Fact>
      <Fact label="Requires">{requirement}</Fact>
    </dl>
  );
}

function Notes({ release }: { release: PublishedRelease }) {
  if (!release.releaseNotes) return null;
  return (
    <div className="mt-4">
      <h3 className="text-sm font-semibold text-slate-900">What&apos;s new in {release.version}</h3>
      <p className="mt-1 whitespace-pre-line text-sm text-slate-700">{release.releaseNotes}</p>
    </div>
  );
}

function Integrity({ release }: { release: PublishedRelease }) {
  return (
    <details className="mt-4 text-sm text-slate-600">
      <summary className="cursor-pointer font-medium text-slate-700">Verify the file (SHA-256)</summary>
      <p className="mt-2 break-all rounded-md bg-slate-50 p-2 font-mono text-xs text-slate-700">{release.sha256}</p>
    </details>
  );
}

function Steps({ title, steps }: { title: string; steps: ReactNode[] }) {
  return (
    <div className="mt-5 border-t border-slate-100 pt-4">
      <h3 className="text-sm font-semibold text-slate-900">{title}</h3>
      <ol className="mt-2 list-decimal space-y-1.5 pl-5 text-sm text-slate-700">
        {steps.map((step, i) => (
          <li key={i}>{step}</li>
        ))}
      </ol>
    </div>
  );
}

function Unavailable({ platform }: { platform: string }) {
  return (
    <div className="mt-4 rounded-lg border border-dashed border-slate-300 bg-slate-50 p-4 text-sm text-slate-700" data-testid="unavailable">
      <p className="font-medium text-slate-900">Not available yet</p>
      <p className="mt-1">No {platform} build has been published. Check back soon.</p>
    </div>
  );
}

function SectionHeading({ id, icon, title, subtitle }: { id: string; icon: ReactNode; title: string; subtitle: string }) {
  return (
    <div className="flex items-start gap-3">
      <span aria-hidden="true" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-emerald-50 text-emerald-700">{icon}</span>
      <div>
        <h2 id={id} className="text-lg font-semibold text-slate-900 sm:text-xl">{title}</h2>
        <p className="text-sm text-slate-600">{subtitle}</p>
      </div>
    </div>
  );
}

function DownloadButton({ platform, label }: { platform: AppPlatformKey; label: string }) {
  return (
    <a href={downloadPathFor(platform)} className={BUTTON} data-testid={`download-${platform}`}>
      <Download className="h-4 w-4" aria-hidden="true" />
      {label}
    </a>
  );
}

export default async function DownloadPage() {
  const userAgent = (await headers()).get("user-agent");
  const inApp = appPlatformFromUserAgent(userAgent);
  const appVersion = appVersionFromUserAgent(userAgent);
  const { WINDOWS: windows, ANDROID: android } = await getPublishedReleases();

  return (
    <main className="mx-auto w-full max-w-4xl px-4 py-10 sm:px-6 sm:py-14">
      <header>
        <h1 className="text-3xl font-bold tracking-tight text-slate-900 sm:text-4xl">Download Nuru Markets Apps</h1>
        <p className="mt-3 max-w-2xl text-base text-slate-600">
          The marketplace, news calendar and community on your computer or phone: one account, the same site. Always download from this page, and check the version and upload date below.
        </p>
      </header>

      <div className="mt-8 grid gap-6">
        <section aria-labelledby="windows-heading" className={CARD} data-platform="WINDOWS">
          <SectionHeading id="windows-heading" icon={<Monitor className="h-5 w-5" />} title="Nuru Markets for Windows – 64-bit" subtitle="Windows 10/11 and later" />
          {inApp === "windows" ? (
            <div className="mt-4 rounded-lg bg-emerald-50 p-4 text-sm text-emerald-900" data-testid="windows-in-app">
              <p className="font-medium">You&apos;re using the Nuru Markets Windows app{appVersion ? ` (version ${appVersion})` : ""}.</p>
              <p className="mt-1">
                The app updates itself when a newer version is published.
                {windows ? ` The latest published version is ${windows.version}, uploaded ${formatReleaseDateTime(windows.uploadedAt)}.` : ""}
              </p>
            </div>
          ) : windows ? (
            <>
              <Facts release={windows} requirement="Windows 10/11, 64-bit" />
              <div className="mt-5">
                <DownloadButton platform="WINDOWS" label="Download for Windows" />
              </div>
              <Notes release={windows} />
              <Integrity release={windows} />
              <Steps
                title="How to install"
                steps={[
                  "Download the installer and open it from your Downloads folder.",
                  <>If Windows shows &ldquo;Windows protected your PC&rdquo;, choose <strong>More info</strong>, then <strong>Run anyway</strong>. The installer isn&apos;t code-signed yet, so Windows asks you to confirm; only do this for a file you downloaded from this page.</>,
                  "Follow the installer, then open Nuru Markets from the Start menu. Sign in with your existing account.",
                ]}
              />
            </>
          ) : (
            <Unavailable platform="Windows" />
          )}
        </section>

        <section aria-labelledby="android-heading" className={CARD} data-platform="ANDROID">
          <SectionHeading id="android-heading" icon={<Smartphone className="h-5 w-5" />} title="Nuru Markets Android APK" subtitle="Android 8.0 and later" />
          {inApp === "android" ? (
            <div className="mt-4 rounded-lg bg-emerald-50 p-4 text-sm text-emerald-900" data-testid="android-in-app">
              <p className="font-medium">You&apos;re already using the Nuru Markets Android app{appVersion ? ` (version ${appVersion})` : ""}.</p>
            </div>
          ) : android ? (
            <>
              <Facts release={android} requirement="Android 8.0 or later" />
              <div className="mt-5">
                <DownloadButton platform="ANDROID" label="Download APK" />
              </div>
              <Notes release={android} />
              <Integrity release={android} />
              <Steps
                title="How to install"
                steps={[
                  "Open this page on your Android phone and tap Download APK.",
                  <>When asked, allow your browser (or the Files app you open the download from) to <strong>install unknown apps</strong>: Settings → Apps → Special app access → Install unknown apps. You can switch it off again afterwards.</>,
                  "Open the downloaded file and tap Install. If Google Play Protect asks to scan the app, let it.",
                  "Open Nuru Markets and sign in with your existing account.",
                ]}
              />
              <p className="mt-4 flex items-start gap-2 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
                <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>Only install APK files from the official Nuru Markets website. An APK from anywhere else could be a copy that steals your details.</span>
              </p>
            </>
          ) : (
            <Unavailable platform="Android" />
          )}
        </section>
      </div>
    </main>
  );
}

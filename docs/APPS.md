# Nuru Markets apps (Android + Windows)

The apps are **additional clients of the live site**, not a second product. Each is a thin native shell that loads
`https://nurumarkets.com` — the same backend, database, accounts, roles, checkout and admin — so every web feature
(marketplace, calendar, news, signals, community, brokers, VPS, partnership, dashboards, seller and admin areas) works
in them with no second implementation to keep in step. Nothing in an app package holds a secret, a database credential or
a privileged key: they are exactly as powerful as a browser tab signed in as that member.

| | Android | Windows |
|---|---|---|
| Folder | `apps/mobile` | `apps/desktop` |
| Technology | Capacitor 9 (native Android WebView) | Tauri v2 (Rust + WebView2) |
| Package / id | `com.nurumarkets.app` | `com.nurumarkets.desktop` |
| Output | Play Store `.aab`, test `.apk` | `.exe` NSIS installer |
| Min OS | Android 8 (API 26) → target API 37 | Windows 10 / 11 |

Why these two: Capacitor is the standard way to ship a web product on Android with real native access (push, deep links,
downloads) and Play-ready build tooling; Tauri produces a ~4 MB Windows installer (Electron is ~100 MB) and its Rust side
lets the shell, not the website, decide what may navigate or open. Both load the live site, so they deploy with it.

## Feature inventory (audited from the site) and how each reaches the apps

| Area | Where | In the apps |
|---|---|---|
| Marketplace, product pages, ratings, reviews, favourites, cart, checkout, licences, downloads | `/marketplace`, `/cart`, `/dashboard/*` | Same pages. **Android: paid items show "Paid items are available on nurumarkets.com" (no buy button); free items download normally.** Windows: full checkout. |
| Economic/news calendar, news, signals, insights, hero chart | `/calendar`, `/news`, `/signals`, `/intelligence`, `/` | Same pages |
| Community (posts, ideas, comments, moderation) | `/community` | Same pages |
| Best brokers, VPS, guides, tutorials, developer resources | `/best-brokers`, `/vps`, `/guides`, `/tutorials`, `/developer-resources` | Same pages |
| Partnership programme | `/partnership`, `/dashboard/partnership` | Same pages |
| Seller dashboard + uploads, admin control centre, impersonation | `/seller`, `/admin` | Same pages; role checks are the site's own, unchanged. Uploads use the WebView's file picker. |
| Auth: email + password, forgot password, Google | `/auth/*` | Email flows are unchanged. **Google uses a system-browser handoff** (below). |
| Notifications / alerts | dashboard + email | **New: push to the phone** (Android). Windows uses the in-page notification centre; native toasts are a follow-up. |
| Search, live chat (tawk.to), legal | `/search`, bubble | Same |

## Website changes made for the apps (all additive; existing behaviour unchanged for browsers)

1. **App Google sign-in handoff** — `/auth/app-google`, `/auth/app-complete`, `/auth/app-return`, a hidden `app-google`
   credentials provider in `src/lib/auth.ts`, `src/lib/security/app-handoff.ts` (+ tests). Only active when the page's
   user agent carries `NuruMarketsApp/`; ordinary visitors never see a difference.
2. **Privacy Policy, Terms, Account deletion** — `/privacy`, `/terms`, `/account-deletion` (footer links, sitemap), and a
   self-service **Delete your account** section at `/dashboard/security` (`src/features/account/`). Google Play requires
   both a privacy URL and an in-app + web deletion path.
3. **Push device registration** — `POST/DELETE /api/push/register`, new table `push_devices` (migration
   `20261201000000_push_devices`, additive), FCM v1 sender `src/lib/push/` hooked into `createNotification()`. **Inert until
   `FCM_SERVICE_ACCOUNT_JSON` is set** (then zero extra queries per notification — it returns before touching the database).
4. **Android App Links file** — `/.well-known/assetlinks.json`, filled from `ANDROID_APP_SHA256_FINGERPRINTS`.
5. **Android paid-item rule** — `src/lib/apps/user-agent.ts` + two lines in the product page. The cart/checkout API itself is
   untouched (the rule is a UI policy for the Play build, not an access control).

## Google sign-in without breaking Google's rules

Google blocks OAuth inside embedded WebViews (`disallowed_useragent`), so:

1. In the app, "Continue with Google" makes a random `verifier`, stores it in the WebView's localStorage and sends only
   `challenge = base64url(sha256(verifier))` to `/auth/app-google?c=…`.
2. The shell intercepts that URL and opens it in the **system browser** (Android: `ACTION_VIEW`; Windows: default browser).
   The normal Google sign-in runs there and lands on `/auth/app-complete`.
3. The site mints a 120-second HMAC-signed code bound to the member and the challenge and redirects to
   `nurumarkets://auth-return?code=…`.
4. The OS hands the link to the app, which loads `/auth/app-return?code=…` in its WebView; that page redeems the code with the
   stored verifier through the `app-google` provider and creates a normal session.

A stolen code is useless without the verifier (which never leaves the app); codes expire in 2 minutes; nothing is stored in the
database; an administrator "viewing as" a member cannot mint one. Verified end to end in `e2e/apps.spec.ts` (including the
wrong-verifier case). The Google OAuth client itself needs no change — the browser leg is the normal web flow on the existing
redirect URI.

## Build and release

Prerequisites on this machine are already installed: JDK 21 (`C:\Users\HomePC\android-dev\jdk21`), Android SDK 37
(`…\android-dev\sdk`), Rust (rustup). Set `JAVA_HOME` and `ANDROID_HOME` as below.

### Android

```powershell
$env:JAVA_HOME = "C:\Users\HomePC\android-dev\jdk21"; $env:ANDROID_HOME = "C:\Users\HomePC\android-dev\sdk"
cd apps\mobile
npm install
npx cap sync android
cd android
.\gradlew.bat assembleDebug     # test APK  → app\build\outputs\apk\debug\app-debug.apk
.\gradlew.bat bundleRelease     # Play AAB  → app\build\outputs\bundle\release\app-release.aab (signed)
.\gradlew.bat assembleRelease   # signed release APK for sideloading
```

* **Signing**: `apps/mobile/android/keystore.properties` (git-ignored) points at the upload keystore
  `C:\Users\HomePC\android-dev\keys\nuru-markets-upload.jks` (alias `nuru-upload`). **Back up that file and its password** — Play
  accepts uploads only from this key unless you ask Google to reset it. Use **Play App Signing** (Play Console does this by default
  for new apps): Google re-signs with its own key, so a lost upload key is recoverable.
* **Versioning**: bump `versionCode` (must increase on every upload) and `versionName` in `apps/mobile/android/app/build.gradle`.
* **Icons/splash**: sources in `apps/mobile/assets/`; regenerate with `npm run assets`.
* **Target SDK 37** (`variables.gradle`), minSdk 26. Permissions: `INTERNET`, `POST_NOTIFICATIONS` only.
* **Push (set up 7 Dec 2026)**: Firebase project **`nuru-markets`** (project number 567108633581, Analytics off) with the Android app
  `com.nurumarkets.app`. `google-services.json` sits in `apps/mobile/android/app/` (git-ignored; re-download it from Firebase
  Project settings → General if it is lost) and is baked into every build since then. The Admin SDK service-account key is
  `C:\Users\HomePC\android-dev\keys\nuru-markets-firebase-adminsdk.json` (**back it up; never commit it**), also stored base64-encoded as
  `FCM_SERVICE_ACCOUNT_JSON` in the nurumarkets.com server's `config/.env` (backups: `~/backups/env-nurumarkets-before-fcm-*.bak`).
  Verified: Google issues an access token for it and the FCM v1 API accepts the request. **Never exercised on a real phone** — install
  the APK, sign in, allow notifications, then trigger any notification for that member. To rotate the key: Firebase → Project
  settings → Service accounts → Generate new private key, replace the env value, delete the old key in Google Cloud IAM.
* **App Links**: `ANDROID_APP_SHA256_FINGERPRINTS` currently holds the **upload key's** SHA-256 (`CF:E3:2F:7C:…:97:42`), which is
  correct for sideloaded release APKs only. After the first Play upload, add the *App signing key certificate* SHA-256 from Play
  Console (Setup → App signing) to it (comma-separated) — App Links from a Play-installed build don't verify without it.
  Check with `https://nurumarkets.com/.well-known/assetlinks.json`. The `nurumarkets://` scheme works regardless.

### Windows

```powershell
cd apps\desktop
npm install
$env:Path = "$env:USERPROFILE\.cargo\bin;$env:Path"
Get-Content signing\updater.env | ForEach-Object { $k,$v = $_ -split '=',2; Set-Item "env:$k" $v }
$env:TAURI_SIGNING_PRIVATE_KEY = Get-Content signing\nuru-updater.key -Raw
npx tauri build --bundles nsis   # → src-tauri\target\release\bundle\nsis\Nuru Markets_<version>_x64-setup.exe (+ .sig)
```

* The installer installs per-user (no admin prompt), registers `nurumarkets://`, installs the WebView2 runtime if missing
  (Windows 11 and updated Windows 10 already have it) and adds Start-menu/uninstall entries.
* **Code signing**: the installer is **not Authenticode-signed** (that needs a paid certificate); Windows SmartScreen shows
  "unknown publisher" until it is. Add `bundle.windows.certificateThumbprint` (or Azure Trusted Signing) when you have one. The
  Microsoft Store path is MSIX and also needs a certificate or a Store account.
* **Updates**: the app checks `https://nurumarkets.com/app-updates/windows/latest.json` on launch and installs a newer signed
  build in passive mode. To release: raise `version` in `tauri.conf.json` and `Cargo.toml`, build, upload the installer somewhere
  public, and publish `latest.json` (format: Tauri updater static JSON — `version`, `notes`, `pub_date`,
  `platforms."windows-x86_64".{url,signature}` with the `.sig` file's text). `public/app-updates/windows/` holds both (the 1.0.0
  installer and `latest.json` are committed there, so the website serves them and the installer is also a direct download link);
  an app only updates when `latest.json`'s `version` is higher than the installed one.
  The updater key in `apps/desktop/signing/` (git-ignored) **must be backed up**; lose it and installed apps can't be updated.
* Native Windows toasts and background push are not built (the site's own in-page notifications work); they'd need Web Push
  (VAPID) — a deliberate phase-2 item.

## Offline and failure behaviour

* **Android**: a failed page load shows the bundled branded offline page (`apps/mobile/www/offline.html`, "Try again" and an
  automatic retry when the connection returns). Sessions persist (the site's own year-long sign-in cookie lives in the WebView).
* **Windows**: the window opens a bundled start page that loads the site once it is reachable, otherwise shows the offline screen;
  once on the site an "You're offline" bar appears if the connection drops.
* Neither app adds load: they make the same requests a browser would and nothing polls. The only new background traffic is the
  Windows launch-time update check (one small static file) and, once configured, FCM delivery (no database work unless the
  member has a registered device).

## Security notes

* The Windows window has **no native API access for the website** (capability file grants IPC to the bundled page only). Any
  navigation off `nurumarkets.com` opens in the default browser, never in-app.
* Android only forwards `nurumarkets://auth-return` codes that match a strict character set and `nurumarkets://open/<path>`
  same-site paths; downloads only attach the session cookie for nurumarkets.com hosts.
* The Android WebView debugging flag is off in release; cleartext traffic is disallowed.
* Account deletion anonymises rather than deletes (financial rows cascade from the user row and must be kept); it is blocked
  while a seller has live listings/unsettled earnings or a partner has unpaid commissions.

## Google Play checklist

* Store listing: name "Nuru Markets", package `com.nurumarkets.app`, category Finance or Business, **privacy policy URL
  `https://nurumarkets.com/privacy`**, **account deletion URL `https://nurumarkets.com/account-deletion`**.
* Data safety form: collects email/name (account), purchase history, user content (posts), device token (push); data is encrypted in
  transit; users can request deletion; no data sold; nothing shared for advertising.
* Declarations: **no financial-services/trading execution** — the app lists software and information, it doesn't execute trades
  or hold funds; say so under the Financial features declaration. Content rating: complete the questionnaire (no violence etc.).
* **Billing policy**: digital goods are not sold inside the app (paid items say they're available on the website). Free downloads
  are fine. Do not add in-app links/buttons that send users to the website to buy.
* "Minimum functionality" policy: the app is a wrapper, so the listing and screenshots should show the app-specific parts
  (push alerts, downloads, deep links, sign-in) and it must not be a plain link to a website — it has those native features.
* Upload the AAB to Internal testing first, then a closed test (new personal developer accounts need 12 testers for 14 days
  before production access), then production.
* Listing assets were generated on 7 Dec 2026 into `Downloads\Nuru Markets Apps\Play Store assets\` (not in the repo): 6 screenshots each
  for phone (1080×1920), 7" (1200×1920) and 10" (1600×2560) tablets, a 512×512 icon, a 1024×500 feature graphic and `listing-text.md`
  (name, short/full description, content-rating and declaration answers, data-safety table). Screenshots are the live site rendered
  with the app's user agent (so no paid "Buy" buttons); retake them when the design changes. Review the data-safety table against the
  privacy policy before submitting — it is your declaration to Google.

## Tests

* Website: `src/lib/security/app-handoff.test.ts`, `src/lib/apps/*.test.ts`, `src/lib/push/*.test.ts`,
  `src/lib/account/deletion-rules.test.ts` (Vitest); `e2e/apps.spec.ts` (Playwright, production build): legal pages, assetlinks,
  Android/Windows paid-item behaviour, the full handoff with right/wrong verifier, push register/unregister, self-service deletion.
* Windows shell: `cargo test` in `apps/desktop/src-tauri` (navigation and deep-link rules).
* Android: debug/release/AAB build verified; see the run report for the device checks that could and couldn't be done here.

## Publishing a build on the website (`/download`)

The public download page and the floating "Get Our App" button read from **Admin → App Downloads** (`/admin/app-downloads`, administrators
only). After building (see above), upload the file there — the Windows `*-setup.exe` (or `.msi`) or the Android `release.apk` (not the `.aab`,
which is for Google Play only) — enter its version, and **publish** it. Until then `/download` honestly says "Not available yet" for that platform.
Each new version is uploaded as a draft, so the live build is never overwritten; publishing it moves the old one into the history. The stable
links are `/api/app-downloads/windows` and `/api/app-downloads/android`. The Windows app's self-updater still reads the static
`public/app-updates/windows/latest.json` — publish a new Windows release in both places. Details: CLAUDE.md, "App downloads".

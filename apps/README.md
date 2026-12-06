# Nuru Markets apps

* `mobile/` — Android (Capacitor). Shell around https://nurumarkets.com with downloads, push, deep links, offline page.
* `desktop/` — Windows (Tauri v2). Shell around https://nurumarkets.com with installer, deep links, single instance, auto-update.

Both are clients of the live site; there is no separate backend. **Architecture, build commands, signing, Google Play and update
steps: [`docs/APPS.md`](../docs/APPS.md).** Secrets (keystores, updater key, `google-services.json`) are git-ignored — never commit them.

//! Nuru Markets for Windows — a thin native shell around https://nurumarkets.com.
//!
//! It adds what a browser tab can't: its own window and installer, the `nurumarkets://` link scheme, a single running
//! copy, downloads straight into the Downloads folder, and a sign-in that works with Google (Google refuses OAuth inside
//! embedded WebViews, so that step happens in the system browser and comes back through a deep link — see docs/APPS.md).
//! The website gets NO access to native APIs: the capability file grants IPC only to the bundled start page.

use tauri::{AppHandle, Manager, Url, WebviewUrl, WebviewWindowBuilder};
use tauri::webview::DownloadEvent;
use tauri_plugin_deep_link::DeepLinkExt;
use tauri_plugin_opener::OpenerExt;
use tauri_plugin_updater::UpdaterExt;

const SITE: &str = "https://nurumarkets.com";
const SITE_HOST: &str = "nurumarkets.com";
const MAIN_WINDOW: &str = "main";

/// Marker the website looks for (src/lib/apps/user-agent.ts); the rest is an ordinary Edge/Chromium agent.
const USER_AGENT: &str = concat!(
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36 Edg/130.0.0.0 NuruMarketsApp/",
    env!("CARGO_PKG_VERSION"),
    " (Windows)"
);

/// Shown over the site while the network is down (the page itself can't load, but pages already open stay usable).
const OFFLINE_BANNER_JS: &str = r#"
(function () {
  if (window.top !== window.self || window.__nuruOffline) return;
  window.__nuruOffline = true;
  function banner() {
    var el = document.getElementById("nuru-offline-banner");
    if (navigator.onLine) { if (el) el.remove(); return; }
    if (el || !document.body) return;
    el = document.createElement("div");
    el.id = "nuru-offline-banner";
    el.setAttribute("role", "status");
    el.textContent = "You're offline — some things won't load until your connection is back.";
    el.style.cssText = "position:fixed;left:0;right:0;bottom:0;z-index:2147483647;padding:10px 16px;background:#0f172a;color:#fff;font:14px 'Segoe UI',sans-serif;text-align:center";
    document.body.appendChild(el);
  }
  window.addEventListener("online", banner);
  window.addEventListener("offline", banner);
  document.addEventListener("DOMContentLoaded", banner);
})();
"#;

fn is_site(url: &Url) -> bool {
    url.scheme() == "https"
        && url
            .host_str()
            .map(|h| h == SITE_HOST || h.ends_with(&format!(".{SITE_HOST}")))
            .unwrap_or(false)
}

/// The page that starts Google sign-in; it must open in the system browser, never in this window.
fn is_google_handoff(url: &Url) -> bool {
    is_site(url) && url.path().starts_with("/auth/app-google")
}

/// Navigations that belong inside the window: the site, the bundled start page, and harmless internal schemes.
fn stays_in_app(url: &Url) -> bool {
    if is_site(url) {
        return !is_google_handoff(url);
    }
    match url.scheme() {
        "tauri" | "about" | "blob" | "data" => true,
        "http" | "https" => url.host_str() == Some("tauri.localhost"),
        _ => false,
    }
}

/// Sign-in codes are base64url plus a dot — refuse anything else before it goes near a URL.
fn valid_code(code: &str) -> bool {
    (16..=512).contains(&code.len()) && code.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.'))
}

/// `nurumarkets://auth-return?code=…` finishes a Google sign-in; `nurumarkets://open/<path>` opens a page.
fn target_for_deep_link(url: &Url) -> Option<Url> {
    if url.scheme() != "nurumarkets" {
        return None;
    }
    match url.host_str() {
        Some("auth-return") => {
            let code = url.query_pairs().find(|(k, _)| k == "code").map(|(_, v)| v.into_owned())?;
            if !valid_code(&code) {
                return None;
            }
            Url::parse(&format!("{SITE}/auth/app-return?code={code}")).ok()
        }
        Some("open") => {
            let path = url.path();
            if !path.starts_with('/') || path.starts_with("//") || path.contains('\\') {
                return None;
            }
            Url::parse(&format!("{SITE}{path}")).ok()
        }
        _ => None,
    }
}

fn focus_main(app: &AppHandle) {
    if let Some(window) = app.get_webview_window(MAIN_WINDOW) {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

fn handle_deep_link(app: &AppHandle, url: &Url) {
    if let Some(target) = target_for_deep_link(url) {
        if let Some(window) = app.get_webview_window(MAIN_WINDOW) {
            let _ = window.navigate(target);
        }
    }
    focus_main(app);
}

fn open_externally(app: &AppHandle, url: &Url) {
    // Only ordinary web and mail links ever leave the app, and always through the user's default handler.
    if matches!(url.scheme(), "http" | "https" | "mailto") {
        let _ = app.opener().open_url(url.as_str(), None::<&str>);
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        // A second launch (or a nurumarkets:// link clicked while the app is open) is handed to the running copy.
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| focus_main(app)))
        .plugin(tauri_plugin_deep_link::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .setup(|app| {
            let handle = app.handle().clone();

            let nav_handle = handle.clone();
            let download_handle = handle.clone();
            let window = WebviewWindowBuilder::new(app, MAIN_WINDOW, WebviewUrl::App("index.html".into()))
                .title("Nuru Markets")
                .inner_size(1280.0, 800.0)
                .min_inner_size(900.0, 600.0)
                .center()
                .user_agent(USER_AGENT)
                .initialization_script(OFFLINE_BANNER_JS)
                .on_navigation(move |url| {
                    if stays_in_app(url) {
                        true
                    } else {
                        open_externally(&nav_handle, url);
                        false
                    }
                })
                // Downloads (EA and indicator files) go straight to the user's Downloads folder.
                .on_download(move |_webview, event| {
                    if let DownloadEvent::Requested { destination, .. } = event {
                        if let (Ok(dir), Some(name)) = (download_handle.path().download_dir(), destination.file_name().map(|n| n.to_owned())) {
                            *destination = dir.join(name);
                        }
                    }
                    true
                })
                .build()?;
            let _ = window.set_focus();

            // The scheme is registered by the installer; in development register it at runtime as well.
            #[cfg(any(windows, target_os = "linux"))]
            let _ = app.deep_link().register_all();

            if let Ok(Some(urls)) = app.deep_link().get_current() {
                for url in urls {
                    handle_deep_link(&handle, &url);
                }
            }
            // Look for a newer version in the background (never blocks start-up; any failure — offline, no manifest yet — is ignored).
            let update_handle = handle.clone();
            tauri::async_runtime::spawn(async move {
                if let Ok(updater) = update_handle.updater() {
                    if let Ok(Some(update)) = updater.check().await {
                        // Passive install mode: Windows shows a small progress window, replaces the app, and starts it again.
                        let _ = update.download_and_install(|_, _| {}, || {}).await;
                    }
                }
            });

            let link_handle = handle.clone();
            app.deep_link().on_open_url(move |event| {
                for url in event.urls() {
                    handle_deep_link(&link_handle, &url);
                }
            });
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running Nuru Markets");
}

#[cfg(test)]
mod tests {
    use super::*;

    fn u(s: &str) -> Url {
        Url::parse(s).unwrap()
    }

    #[test]
    fn the_site_and_start_page_stay_in_the_window() {
        assert!(stays_in_app(&u("https://nurumarkets.com/marketplace")));
        assert!(stays_in_app(&u("https://www.nurumarkets.com/")));
        assert!(stays_in_app(&u("http://tauri.localhost/index.html")));
        assert!(stays_in_app(&u("about:blank")));
    }

    #[test]
    fn lookalike_and_other_hosts_leave_the_app() {
        assert!(!stays_in_app(&u("https://nurumarkets.com.evil.example/")));
        assert!(!stays_in_app(&u("https://evilnurumarkets.com/")));
        assert!(!stays_in_app(&u("https://example.com/")));
        assert!(!stays_in_app(&u("http://nurumarkets.com/")));
    }

    #[test]
    fn google_sign_in_page_goes_to_the_system_browser() {
        assert!(is_google_handoff(&u("https://nurumarkets.com/auth/app-google?c=abc")));
        assert!(!stays_in_app(&u("https://nurumarkets.com/auth/app-google?c=abc")));
        assert!(stays_in_app(&u("https://nurumarkets.com/auth/sign-in")));
    }

    #[test]
    fn deep_links_map_to_site_pages_only() {
        let code = "a".repeat(40);
        let t = target_for_deep_link(&u(&format!("nurumarkets://auth-return?code={code}"))).unwrap();
        assert_eq!(t.as_str(), format!("https://nurumarkets.com/auth/app-return?code={code}"));
        assert_eq!(target_for_deep_link(&u("nurumarkets://open/marketplace/x")).unwrap().as_str(), "https://nurumarkets.com/marketplace/x");
        assert!(target_for_deep_link(&u("nurumarkets://auth-return?code=short")).is_none());
        assert!(target_for_deep_link(&u("nurumarkets://auth-return?code=aaaaaaaaaaaaaaaa%26evil%3D1")).is_none());
        assert!(target_for_deep_link(&u("nurumarkets://open//evil.example/x")).is_none());
        assert!(target_for_deep_link(&u("nurumarkets://other/x")).is_none());
        assert!(target_for_deep_link(&u("https://nurumarkets.com/x")).is_none());
    }
}

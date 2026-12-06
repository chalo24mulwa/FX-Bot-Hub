package com.nurumarkets.app;

import android.app.DownloadManager;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.os.Environment;
import android.webkit.CookieManager;
import android.webkit.URLUtil;
import android.webkit.WebResourceRequest;
import android.webkit.WebView;
import android.widget.Toast;
import androidx.activity.EdgeToEdge;
import com.getcapacitor.Bridge;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.BridgeWebViewClient;
import java.util.regex.Pattern;

/**
 * Nuru Markets shell. The app is a thin native wrapper around https://nurumarkets.com (same backend, accounts and roles);
 * this class adds the three things a bare WebView can't do:
 *
 *  1. Google sign-in. Google refuses OAuth inside embedded WebViews, so /auth/app-google is opened in the system browser;
 *     the site finishes the sign-in there and returns to the app through nurumarkets://auth-return?code=…, which is
 *     forwarded to /auth/app-return inside the WebView to complete the session (see docs/APPS.md).
 *  2. File downloads (EA/indicator files) via the system DownloadManager, carrying the WebView's session cookie.
 *  3. Deep links (nurumarkets:// and https://nurumarkets.com/…) so links open the right screen.
 */
public class MainActivity extends BridgeActivity {

    private static final String SITE = "https://nurumarkets.com";
    private static final String HOST = "nurumarkets.com";
    /** Sign-in codes are base64url + a dot; refuse anything else before it goes anywhere near a URL. */
    private static final Pattern CODE_PATTERN = Pattern.compile("^[A-Za-z0-9_.\\-]{16,512}$");

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);

        Bridge bridge = getBridge();
        if (bridge == null) return;
        bridge.setWebViewClient(new AppWebViewClient(bridge));
        WebView webView = bridge.getWebView();
        webView.setDownloadListener((url, userAgent, contentDisposition, mimeType, contentLength) ->
            startDownload(url, userAgent, contentDisposition, mimeType));
    }

    /** Sends the Google sign-in start page to the system browser; everything else behaves as Capacitor's default. */
    private class AppWebViewClient extends BridgeWebViewClient {

        AppWebViewClient(Bridge bridge) {
            super(bridge);
        }

        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            Uri uri = request.getUrl();
            if (isGoogleHandoff(uri)) {
                openInBrowser(uri);
                return true;
            }
            return super.shouldOverrideUrlLoading(view, request);
        }
    }

    private static boolean isGoogleHandoff(Uri uri) {
        return (
            "https".equals(uri.getScheme()) &&
            HOST.equalsIgnoreCase(uri.getHost()) &&
            uri.getPath() != null &&
            uri.getPath().startsWith("/auth/app-google")
        );
    }

    private void openInBrowser(Uri uri) {
        try {
            startActivity(new Intent(Intent.ACTION_VIEW, uri).addCategory(Intent.CATEGORY_BROWSABLE));
        } catch (Exception e) {
            Toast.makeText(this, "No browser available to sign in with Google.", Toast.LENGTH_LONG).show();
        }
    }

    private void startDownload(String url, String userAgent, String contentDisposition, String mimeType) {
        try {
            Uri uri = Uri.parse(url);
            // Only the site itself may be downloaded from with the session cookie attached.
            boolean ours = "https".equals(uri.getScheme()) && uri.getHost() != null && (HOST.equalsIgnoreCase(uri.getHost()) || uri.getHost().endsWith("." + HOST));
            if (!ours) {
                startActivity(new Intent(Intent.ACTION_VIEW, uri));
                return;
            }
            DownloadManager.Request request = new DownloadManager.Request(uri);
            String cookies = CookieManager.getInstance().getCookie(url);
            if (cookies != null) request.addRequestHeader("Cookie", cookies);
            if (userAgent != null) request.addRequestHeader("User-Agent", userAgent);
            String fileName = URLUtil.guessFileName(url, contentDisposition, mimeType);
            request.setTitle(fileName);
            request.setMimeType(mimeType);
            request.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
            request.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, fileName);
            DownloadManager manager = (DownloadManager) getSystemService(Context.DOWNLOAD_SERVICE);
            manager.enqueue(request);
            Toast.makeText(this, "Downloading " + fileName, Toast.LENGTH_SHORT).show();
        } catch (Exception e) {
            Toast.makeText(this, "Couldn't start the download. Try again from the website.", Toast.LENGTH_LONG).show();
        }
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        handleDeepLink(intent);
    }

    private void handleDeepLink(Intent intent) {
        if (intent == null || intent.getData() == null || getBridge() == null) return;
        Uri data = intent.getData();
        WebView webView = getBridge().getWebView();
        if (webView == null) return;

        if ("nurumarkets".equals(data.getScheme())) {
            if ("auth-return".equals(data.getHost())) {
                String code = data.getQueryParameter("code");
                if (code != null && CODE_PATTERN.matcher(code).matches()) {
                    webView.loadUrl(SITE + "/auth/app-return?code=" + Uri.encode(code));
                }
            } else if ("open".equals(data.getHost())) {
                // nurumarkets://open/marketplace/some-product → https://nurumarkets.com/marketplace/some-product
                String path = data.getEncodedPath() == null ? "" : data.getEncodedPath();
                if (path.startsWith("/") && !path.startsWith("//")) webView.loadUrl(SITE + path);
            }
            return;
        }

        if ("https".equals(data.getScheme()) && HOST.equalsIgnoreCase(data.getHost())) {
            if (isGoogleHandoff(data)) return; // never loop the browser handoff back into the WebView
            // Opened from a notification or an App Link: show that page (only if it isn't what's already showing).
            String target = data.toString();
            if (!target.equals(webView.getUrl())) webView.loadUrl(target);
        }
    }
}

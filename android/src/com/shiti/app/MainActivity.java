package com.shiti.app;

import android.app.Activity;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.content.pm.ProviderInfo;
import android.content.Intent;
import android.content.res.Configuration;
import android.graphics.Color;
import android.graphics.drawable.ColorDrawable;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Process;
import android.view.View;
import android.webkit.ValueCallback;
import android.webkit.JavascriptInterface;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.util.HashMap;
import java.util.Map;

public final class MainActivity extends Activity {
    private static final String APP_HOST = "appassets.local";
    private static final String APP_ORIGIN = "https://" + APP_HOST;
    private static final String START_URL = APP_ORIGIN + "/static/index.html";
    private static final int FILE_REQUEST_CODE = 1001;
    private static final String APPEARANCE_PREFS = "appearance";
    private static final String APPEARANCE_KEY = "preference";
    private static final int LIGHT_BACKGROUND = Color.rgb(246, 248, 252);
    private static final int DARK_BACKGROUND = Color.rgb(18, 23, 34);
    // View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR was added in API 26, above our compile SDK.
    private static final int LIGHT_NAVIGATION_BAR_FLAG = 0x00000010;

    private WebView webView;
    private ValueCallback<Uri[]> pendingFileSelection;
    private volatile boolean systemDark;
    private boolean backDecisionPending;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        systemDark = isNightMode(getResources().getConfiguration());
        applyNativeTheme(isDark(getPreference()));

        webView = new WebView(this);
        webView.setBackgroundColor(isDark(getPreference()) ? DARK_BACKGROUND : LIGHT_BACKGROUND);
        webView.setOverScrollMode(View.OVER_SCROLL_NEVER);
        setContentView(webView);

        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(true); // Android's document picker returns content:// URIs.
        settings.setJavaScriptCanOpenWindowsAutomatically(false);
        settings.setSupportMultipleWindows(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        webView.addJavascriptInterface(new AppearanceBridge(), "ShitiAppearance");
        webView.setWebViewClient(new AppWebViewClient());
        webView.setWebChromeClient(new AppWebChromeClient());
        if (savedInstanceState == null || webView.restoreState(savedInstanceState) == null) {
            webView.loadUrl(START_URL);
        }
    }

    @Override
    protected void onSaveInstanceState(Bundle outState) {
        webView.saveState(outState);
        super.onSaveInstanceState(outState);
    }

    @Override
    public void onConfigurationChanged(Configuration newConfig) {
        super.onConfigurationChanged(newConfig);
        // Keep the WebView alive so an unfinished practice or import survives rotation.
        boolean wasDark = systemDark;
        systemDark = isNightMode(newConfig);
        applyNativeTheme(isDark(getPreference()));
        if (webView != null && wasDark != systemDark) {
            webView.evaluateJavascript(
                "window.dispatchEvent(new CustomEvent('shiti:system-theme',{detail:{dark:"
                    + systemDark + "}}));", null);
        }
    }

    private static boolean isNightMode(Configuration configuration) {
        return (configuration.uiMode & Configuration.UI_MODE_NIGHT_MASK)
            == Configuration.UI_MODE_NIGHT_YES;
    }

    private static boolean validPreference(String preference) {
        return "system".equals(preference) || "light".equals(preference) || "dark".equals(preference);
    }

    private String getPreference() {
        SharedPreferences preferences = getSharedPreferences(APPEARANCE_PREFS, MODE_PRIVATE);
        String value = preferences.getString(APPEARANCE_KEY, "system");
        return validPreference(value) ? value : "system";
    }

    private boolean isDark(String preference) {
        return "dark".equals(preference) || ("system".equals(preference) && systemDark);
    }

    private void applyNativeTheme(boolean dark) {
        int background = dark ? DARK_BACKGROUND : LIGHT_BACKGROUND;
        getWindow().setBackgroundDrawable(new ColorDrawable(background));
        getWindow().setStatusBarColor(background);
        getWindow().setNavigationBarColor(background);
        View decor = getWindow().getDecorView();
        int flags = decor.getSystemUiVisibility();
        flags &= ~(View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR | LIGHT_NAVIGATION_BAR_FLAG);
        if (!dark) {
            flags |= View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
            if (Build.VERSION.SDK_INT >= 26) flags |= LIGHT_NAVIGATION_BAR_FLAG;
        }
        decor.setSystemUiVisibility(flags);
        if (webView != null) webView.setBackgroundColor(background);
    }

    private final class AppearanceBridge {
        @JavascriptInterface
        public String getPreference() {
            return MainActivity.this.getPreference();
        }

        @JavascriptInterface
        public boolean isSystemDark() {
            return systemDark;
        }

        @JavascriptInterface
        public void setAppearance(String preference, boolean dark) {
            if (!validPreference(preference)) return;
            SharedPreferences preferences = getSharedPreferences(APPEARANCE_PREFS, MODE_PRIVATE);
            if (!preference.equals(preferences.getString(APPEARANCE_KEY, "system"))) {
                preferences.edit().putString(APPEARANCE_KEY, preference).apply();
            }
            // For system mode, Android configuration is authoritative. The
            // renderer supplies its resolved colour for fixed modes.
            final boolean resolvedDark = "system".equals(preference) ? systemDark : dark;
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    if (!isFinishing() && !isDestroyed()) applyNativeTheme(resolvedDark);
                }
            });
        }
    }

    @Override
    public void onBackPressed() {
        if (backDecisionPending) return;
        if (webView == null) {
            // The page has not reached its navigation setup yet.
            return;
        }
        backDecisionPending = true;
        try {
            webView.evaluateJavascript(
                "window.ShitiNavigation && typeof window.ShitiNavigation.back === 'function' ? Boolean(window.ShitiNavigation.back()) : null",
                new ValueCallback<String>() {
                    @Override
                    public void onReceiveValue(String result) {
                        backDecisionPending = false;
                        if (isFinishing() || isDestroyed()) return;
                        // Only an explicit false from the initialized page
                        // means the second home-screen Back should exit.
                        if ("false".equals(result)) MainActivity.super.onBackPressed();
                    }
                });
        } catch (RuntimeException error) {
            // A loading or destroyed WebView cannot decide yet; consume Back.
            backDecisionPending = false;
        }
    }

    @Override
    protected void onDestroy() {
        if (pendingFileSelection != null) {
            pendingFileSelection.onReceiveValue(null);
            pendingFileSelection = null;
        }
        if (webView != null) {
            webView.stopLoading();
            webView.destroy();
            webView = null;
        }
        super.onDestroy();
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == FILE_REQUEST_CODE && pendingFileSelection != null) {
            ValueCallback<Uri[]> callback = pendingFileSelection;
            pendingFileSelection = null;
            Uri[] result = null;
            try {
                Uri[] selected = WebChromeClient.FileChooserParams.parseResult(resultCode, data);
                if (selected != null && selected.length == 1 && canImportDocument(selected[0])) {
                    result = selected;
                } else if (resultCode == RESULT_OK) {
                    Toast.makeText(this, "无法读取所选文件，请重新选择 DOCX 或 PDF", Toast.LENGTH_SHORT).show();
                }
            } catch (RuntimeException error) {
                // A third-party picker/provider can return malformed or inaccessible data.
                Toast.makeText(this, "无法读取所选文件，请重新选择 DOCX 或 PDF", Toast.LENGTH_SHORT).show();
            }
            callback.onReceiveValue(result);
        }
    }

    private boolean canImportDocument(Uri uri) {
        if (uri == null || !DocumentSelectionPolicy.isContentDocument(uri.toString())) return false;
        ProviderInfo provider = getPackageManager().resolveContentProvider(DocumentSelectionPolicy.providerAuthority(uri.toString()), 0);
        if (provider == null || provider.applicationInfo == null) return false;
        boolean readGranted = checkUriPermission(uri, Process.myPid(), Process.myUid(),
            Intent.FLAG_GRANT_READ_URI_PERMISSION) == PackageManager.PERMISSION_GRANTED;
        return DocumentSelectionPolicy.isAllowed(uri.toString(), provider.applicationInfo.uid,
            Process.myUid(), readGranted);
    }

    private static boolean isAppResource(Uri uri) {
        return "https".equals(uri.getScheme())
            && APP_HOST.equals(uri.getHost())
            && uri.getPort() == -1
            && uri.getPath() != null
            && uri.getPath().startsWith("/static/");
    }

    private static WebResourceResponse blockedResponse() {
        return response("text/plain", 403, "Forbidden", new ByteArrayInputStream(new byte[0]));
    }

    private static WebResourceResponse response(String mime, int status, String reason, InputStream content) {
        Map<String, String> headers = new HashMap<>();
        headers.put("X-Content-Type-Options", "nosniff");
        headers.put("Cache-Control", "no-store");
        return new WebResourceResponse(mime, "UTF-8", status, reason, headers, content);
    }

    private static String mimeType(String path) {
        if (path.endsWith(".html")) return "text/html";
        if (path.endsWith(".js")) return "application/javascript";
        if (path.endsWith(".css")) return "text/css";
        if (path.endsWith(".json") || path.endsWith(".map")) return "application/json";
        if (path.endsWith(".svg")) return "image/svg+xml";
        if (path.endsWith(".png")) return "image/png";
        if (path.endsWith(".jpg") || path.endsWith(".jpeg")) return "image/jpeg";
        if (path.endsWith(".webp")) return "image/webp";
        if (path.endsWith(".woff2")) return "font/woff2";
        return "application/octet-stream";
    }

    private final class AppWebViewClient extends WebViewClient {
        @Override
        public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
            Uri uri = request.getUrl();
            if (!isAppResource(uri)) return blockedResponse();

            String relativePath = uri.getPath().substring("/static/".length());
            if (relativePath.isEmpty() || relativePath.contains("..") ||
                relativePath.indexOf('\\') >= 0 || relativePath.indexOf('\0') >= 0) {
                return blockedResponse();
            }
            try {
                InputStream content = getAssets().open("static/" + relativePath);
                return response(mimeType(relativePath), 200, "OK", content);
            } catch (IOException error) {
                return response("text/plain", 404, "Not Found", new ByteArrayInputStream(new byte[0]));
            }
        }

        @Override
        public boolean shouldOverrideUrlLoading(WebView view, String url) {
            // The app is a single local page. Do not open a browser or follow links.
            return !START_URL.equals(url);
        }

        // API 24 added this overload. Deliberately omit @Override so the code
        // also compiles against Android SDK 23, while Android 26+ calls it.
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            return shouldOverrideUrlLoading(view, request.getUrl().toString());
        }
    }

    private final class AppWebChromeClient extends WebChromeClient {
        @Override
        public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback,
                                         FileChooserParams params) {
            if (pendingFileSelection != null) pendingFileSelection.onReceiveValue(null);
            pendingFileSelection = callback;

            Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
            intent.addCategory(Intent.CATEGORY_OPENABLE);
            intent.setType("*/*");
            intent.putExtra(Intent.EXTRA_MIME_TYPES, new String[] {
                "application/pdf",
                "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
            });
            intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            try {
                startActivityForResult(intent, FILE_REQUEST_CODE);
                return true;
            } catch (android.content.ActivityNotFoundException error) {
                pendingFileSelection = null;
                Toast.makeText(MainActivity.this, "找不到文件选择器", Toast.LENGTH_SHORT).show();
                return false;
            }
        }
    }
}

/** Policy shared by the document-picker callback and the host-side security checks. */
final class DocumentSelectionPolicy {
    private DocumentSelectionPolicy() {}

    static String providerAuthority(String value) {
        if (value == null) return null;
        try {
            java.net.URI uri = new java.net.URI(value);
            if (!"content".equals(uri.getScheme()) || uri.getRawAuthority() == null
                || uri.getPath() == null || uri.getPath().isEmpty()) return null;
            String authority = uri.getRawAuthority();
            if (authority.indexOf('%') >= 0) return null;
            int separator = authority.indexOf('@');
            if (separator >= 0) {
                // Android uses numeric userId@authority for work-profile documents.
                String userId = authority.substring(0, separator);
                if (userId.isEmpty()) return null;
                for (int index = 0; index < userId.length(); index++) {
                    if (userId.charAt(index) < '0' || userId.charAt(index) > '9') return null;
                }
                Integer.parseInt(userId);
                authority = authority.substring(separator + 1);
            }
            return authority.isEmpty() || authority.indexOf('@') >= 0 ? null : authority;
        } catch (java.net.URISyntaxException error) {
            return null;
        } catch (NumberFormatException error) {
            return null;
        }
    }

    static boolean isContentDocument(String value) {
        return providerAuthority(value) != null;
    }

    static boolean isAllowed(String uri, int providerUid, int appUid, boolean readGranted) {
        return isContentDocument(uri) && readGranted && providerUid >= 0 && providerUid != appUid;
    }
}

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
import android.util.AtomicFile;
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
import java.io.ByteArrayOutputStream;
import java.io.BufferedWriter;
import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStream;
import java.io.OutputStreamWriter;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.Locale;
import org.json.JSONObject;
import java.io.IOException;
import java.io.InputStream;
import java.util.HashMap;
import java.util.Map;

public final class MainActivity extends Activity {
    private static final String APP_HOST = "appassets.local";
    private static final String APP_ORIGIN = "https://" + APP_HOST;
    private static final String START_URL = APP_ORIGIN + "/static/index.html";
    private static final int FILE_REQUEST_CODE = 1001;
    private static final int BACKUP_REQUEST_CODE = 1002;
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
    private volatile boolean activityDestroyed;
    private final BackupExportOperation backupExport = new BackupExportOperation();
    private CheckpointFiles checkpointFiles;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        checkpointFiles = new CheckpointFiles(new File(getFilesDir(), "checkpoints"));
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
        webView.addJavascriptInterface(new FilesBridge(), "ShitiFiles");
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

    private final class FilesBridge {
        @JavascriptInterface
        public boolean exportBackup(String json, final String fileName) {
            if (activityDestroyed) return false;
            try {
                if (!backupExport.begin(json)) return false;
            } catch (IllegalArgumentException error) {
                notifyBackupResult("error", "备份内容为空或超过 50 MB，请减少题库后重试。");
                return true;
            }
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    if (activityDestroyed || isFinishing() || webView == null) {
                        backupExport.abandon();
                        return;
                    }
                    if (!START_URL.equals(webView.getUrl()) || pendingFileSelection != null) {
                        backupExport.complete(false, null, backupResult);
                        return;
                    }
                    Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
                    intent.addCategory(Intent.CATEGORY_OPENABLE);
                    intent.setType("application/json");
                    intent.putExtra(Intent.EXTRA_TITLE, LocalJsonFiles.safeFileName(fileName));
                    intent.addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
                    try {
                        startActivityForResult(intent, BACKUP_REQUEST_CODE);
                    } catch (RuntimeException error) {
                        backupExport.complete(false, null, backupResult);
                    }
                }
            });
            return true;
        }

        @JavascriptInterface
        public boolean writeCheckpoint(String bankId, String json) {
            // JavascriptInterface executes on WebView's bridge thread. Complete
            // the atomic write before returning to the answer event in JavaScript.
            return !activityDestroyed && checkpointFiles.write(bankId, json);
        }

        @JavascriptInterface
        public String readCheckpoint(String bankId) {
            return activityDestroyed ? CheckpointFiles.READ_ERROR : checkpointFiles.read(bankId);
        }

        @JavascriptInterface
        public boolean removeCheckpoint(String bankId) {
            return !activityDestroyed && checkpointFiles.remove(bankId);
        }
    }

    private final BackupExportOperation.Result backupResult = new BackupExportOperation.Result() {
        @Override
        public void finished(String status, String message) {
            notifyBackupResult(status, message);
        }
    };

    private void notifyBackupResult(final String status, final String message) {
        runOnUiThread(new Runnable() {
            @Override
            public void run() {
                if (activityDestroyed || isFinishing() || webView == null) return;
                String script = "window.ShitiBackupUI && typeof window.ShitiBackupUI.exportFinished === 'function'"
                    + " && window.ShitiBackupUI.exportFinished(" + JSONObject.quote(status) + ","
                    + JSONObject.quote(message) + ");";
                webView.evaluateJavascript(script, null);
            }
        });
    }

    private void receiveBackupDestination(int resultCode, Intent data) {
        if (!backupExport.isBusy()) return;
        if (resultCode != RESULT_OK) {
            backupExport.complete(true, null, backupResult);
            return;
        }
        final Uri destination;
        try {
            destination = data == null ? null : data.getData();
            if (!canAccessDocument(destination, Intent.FLAG_GRANT_WRITE_URI_PERMISSION)) {
                backupExport.complete(false, null, backupResult);
                return;
            }
        } catch (RuntimeException error) {
            backupExport.complete(false, null, backupResult);
            return;
        }
        new Thread(new Runnable() {
            @Override
            public void run() {
                backupExport.complete(false, new BackupExportOperation.Destination() {
                    @Override
                    public OutputStream open() throws IOException {
                        return getContentResolver().openOutputStream(destination, "wt");
                    }
                }, backupResult);
            }
        }, "shiti-backup-export").start();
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
        activityDestroyed = true;
        backupExport.abandon();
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
        if (requestCode == BACKUP_REQUEST_CODE) {
            receiveBackupDestination(resultCode, data);
            return;
        }
        if (requestCode == FILE_REQUEST_CODE && pendingFileSelection != null) {
            ValueCallback<Uri[]> callback = pendingFileSelection;
            pendingFileSelection = null;
            Uri[] result = null;
            try {
                Uri[] selected = WebChromeClient.FileChooserParams.parseResult(resultCode, data);
                if (selected != null && selected.length == 1 && canAccessDocument(selected[0], Intent.FLAG_GRANT_READ_URI_PERMISSION)) {
                    result = selected;
                } else if (resultCode == RESULT_OK) {
                    Toast.makeText(this, "无法读取所选文件，请重新选择", Toast.LENGTH_SHORT).show();
                }
            } catch (RuntimeException error) {
                // A third-party picker/provider can return malformed or inaccessible data.
                Toast.makeText(this, "无法读取所选文件，请重新选择", Toast.LENGTH_SHORT).show();
            }
            callback.onReceiveValue(result);
        }
    }

    private boolean canAccessDocument(Uri uri, int permission) {
        if (uri == null || !DocumentSelectionPolicy.isContentDocument(uri.toString())) return false;
        ProviderInfo provider = getPackageManager().resolveContentProvider(DocumentSelectionPolicy.providerAuthority(uri.toString()), 0);
        if (provider == null || provider.applicationInfo == null) return false;
        boolean permissionGranted = checkUriPermission(uri, Process.myPid(), Process.myUid(),
            permission) == PackageManager.PERMISSION_GRANTED;
        return DocumentSelectionPolicy.isAllowed(uri.toString(), provider.applicationInfo.uid,
            Process.myUid(), permissionGranted);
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
            if (backupExport.isBusy()) return false;
            if (pendingFileSelection != null) pendingFileSelection.onReceiveValue(null);
            pendingFileSelection = callback;

            Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
            intent.addCategory(Intent.CATEGORY_OPENABLE);
            String[] types = LocalJsonFiles.acceptedMimeTypes(params.getAcceptTypes());
            intent.setType(types.length == 1 ? types[0] : "*/*");
            intent.putExtra(Intent.EXTRA_MIME_TYPES, types);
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

/** Shared limits and UTF-8 streaming; never accepts paths supplied by JavaScript. */
final class LocalJsonFiles {
    static final int MAX_BYTES = 50 * 1024 * 1024;
    private LocalJsonFiles() {}

    static boolean withinLimit(String value) {
        if (value == null || value.isEmpty() || value.length() > MAX_BYTES) return false;
        long bytes = 0;
        for (int index = 0; index < value.length(); index++) {
            char c = value.charAt(index);
            if (c < 0x80) bytes++;
            else if (c < 0x800) bytes += 2;
            else if (Character.isHighSurrogate(c) && index + 1 < value.length()
                && Character.isLowSurrogate(value.charAt(index + 1))) { bytes += 4; index++; }
            else bytes += Character.isSurrogate(c) ? 1 : 3;
            if (bytes > MAX_BYTES) return false;
        }
        return true;
    }

    static void writeUtf8(String json, OutputStream output) throws IOException {
        BufferedWriter writer = new BufferedWriter(new OutputStreamWriter(output, StandardCharsets.UTF_8));
        writer.write(json);
        writer.flush();
    }

    static String safeFileName(String value) {
        String name = value == null ? "" : value.trim();
        name = name.replaceAll("[\\\\/\\p{Cntrl}]", "_");
        if (name.length() > 100) name = name.substring(0, 100);
        if (name.isEmpty() || ".".equals(name) || "..".equals(name)) name = "shiti-backup";
        if (!name.toLowerCase(Locale.ROOT).endsWith(".json")) name += ".json";
        return name;
    }

    static String[] acceptedMimeTypes(String[] accepted) {
        boolean json = false, questions = false;
        if (accepted != null) for (String value : accepted) {
            if (value == null) continue;
            for (String token : value.toLowerCase(Locale.ROOT).split(",")) {
                String type = token.trim();
                json |= "application/json".equals(type) || ".json".equals(type);
                questions |= "application/pdf".equals(type) || ".pdf".equals(type)
                    || ".docx".equals(type)
                    || "application/vnd.openxmlformats-officedocument.wordprocessingml.document".equals(type);
            }
        }
        if (json && !questions) return new String[] { "application/json" };
        if (json) return new String[] { "application/json", "application/pdf",
            "application/vnd.openxmlformats-officedocument.wordprocessingml.document" };
        return new String[] { "application/pdf",
            "application/vnd.openxmlformats-officedocument.wordprocessingml.document" };
    }

    static String checkpointName(String bankId) {
        if (bankId == null || bankId.isEmpty() || bankId.length() > 4096) throw new IllegalArgumentException();
        try {
            byte[] hash = MessageDigest.getInstance("SHA-256").digest(bankId.getBytes(StandardCharsets.UTF_8));
            StringBuilder name = new StringBuilder(69);
            final String hex = "0123456789abcdef";
            for (byte part : hash) name.append(hex.charAt((part & 0xff) >>> 4)).append(hex.charAt(part & 15));
            return name.append(".json").toString();
        } catch (NoSuchAlgorithmException error) {
            throw new IllegalStateException(error);
        }
    }
}

/** One export at a time; selection cancellation never opens a destination. */
final class BackupExportOperation {
    interface Destination { OutputStream open() throws IOException; }
    interface Result { void finished(String status, String message); }
    private String json;
    private boolean busy;
    private boolean claimed;

    synchronized boolean begin(String value) {
        if (busy) return false;
        if (!LocalJsonFiles.withinLimit(value)) throw new IllegalArgumentException();
        json = value; busy = true; claimed = false;
        return true;
    }
    synchronized boolean isBusy() { return busy; }
    synchronized void abandon() { json = null; busy = false; claimed = true; }

    void complete(boolean cancelled, Destination destination, Result callback) {
        final String value;
        synchronized (this) {
            if (!busy || claimed) return;
            claimed = true; value = json; json = null;
        }
        String status = "error", message = "备份保存失败，请重新选择保存位置。";
        try {
            if (cancelled) { status = "cancelled"; message = "已取消导出。"; }
            else if (destination != null) {
                try (OutputStream output = destination.open()) {
                    if (output == null) throw new IOException();
                    LocalJsonFiles.writeUtf8(value, output);
                }
                status = "saved"; message = "备份已保存。";
            }
        } catch (IOException error) {
            // Never include provider errors or backup contents in messages or logs.
        } catch (RuntimeException error) {
            // Includes permission revoked between selection and opening the URI.
        } finally {
            synchronized (this) { busy = false; }
        }
        callback.finished(status, message);
    }
}

/** Synchronous durable journal, isolated from the optional user-selected export. */
final class CheckpointFiles {
    static final String READ_ERROR = "!shiti-checkpoint-read-error";
    private static final Object LOCK = new Object();
    private final File directory;
    CheckpointFiles(File directory) { this.directory = directory; }

    boolean write(String bankId, String json) {
        if (!LocalJsonFiles.withinLimit(json)) return false;
        synchronized (LOCK) {
            FileOutputStream output = null;
            AtomicFile file = null;
            try {
                File target = new File(directory, LocalJsonFiles.checkpointName(bankId));
                if (!directory.isDirectory() && !directory.mkdirs()) return false;
                file = new AtomicFile(target);
                output = file.startWrite();
                LocalJsonFiles.writeUtf8(json, output);
                output.getFD().sync();
                file.finishWrite(output);
                return true;
            } catch (IOException error) {
                rollback(file, output);
                return false;
            } catch (RuntimeException error) {
                rollback(file, output);
                return false;
            }
        }
    }

    private static void rollback(AtomicFile file, FileOutputStream output) {
        if (file == null || output == null) return;
        try { file.failWrite(output); } catch (RuntimeException ignored) { /* Report failure through the bridge. */ }
    }

    String read(String bankId) {
        synchronized (LOCK) {
            try {
                File target = new File(directory, LocalJsonFiles.checkpointName(bankId));
                if (directory.exists() && (!directory.isDirectory() || !directory.canRead())) return READ_ERROR;
                if (!target.exists() && !new File(target.getPath() + ".bak").exists()) return null;
                AtomicFile file = new AtomicFile(target);
                try (InputStream input = file.openRead(); ByteArrayOutputStream bytes = new ByteArrayOutputStream()) {
                    byte[] buffer = new byte[8192];
                    int count;
                    while ((count = input.read(buffer)) != -1) {
                        if ((long) bytes.size() + count > LocalJsonFiles.MAX_BYTES) return READ_ERROR;
                        bytes.write(buffer, 0, count);
                    }
                    return new String(bytes.toByteArray(), StandardCharsets.UTF_8);
                }
            } catch (IOException error) { return READ_ERROR; }
            catch (RuntimeException error) { return READ_ERROR; }
        }
    }

    boolean remove(String bankId) {
        synchronized (LOCK) {
            try {
                File target = new File(directory, LocalJsonFiles.checkpointName(bankId));
                new AtomicFile(target).delete();
                return !target.exists() && !new File(target.getPath() + ".bak").exists()
                    && !new File(target.getPath() + ".new").exists();
            } catch (RuntimeException error) { return false; }
        }
    }
}

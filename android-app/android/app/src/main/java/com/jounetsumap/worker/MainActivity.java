package com.jounetsumap.worker;

import android.Manifest;
import android.app.AlertDialog;
import android.app.DownloadManager;
import android.app.PendingIntent;
import android.content.ActivityNotFoundException;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.PackageInfo;
import android.content.pm.PackageInstaller;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.os.ParcelFileDescriptor;
import android.provider.Settings;
import android.view.View;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import android.webkit.URLUtil;
import android.webkit.WebView;
import android.widget.Toast;
import androidx.activity.EdgeToEdge;
import androidx.activity.SystemBarStyle;
import androidx.annotation.NonNull;
import androidx.browser.customtabs.CustomTabsIntent;
import androidx.core.content.ContextCompat;
import androidx.core.content.pm.PackageInfoCompat;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsAnimationCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.WebViewListener;
import java.io.FileInputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.util.List;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONObject;

public class MainActivity extends BridgeActivity {

    private static final String APK_MIME_TYPE = "application/vnd.android.package-archive";
    private static final String ALLOWED_ORIGIN_PREFIX = "https://jounetsu-map.pages.dev/";
    private static final String ALLOWED_APK_HOST = "jounetsu-map.pages.dev";
    private static final String ALLOWED_APK_PATH = "/downloads/jounetsu-map.apk";
    private static final String ACTION_INSTALL_RESULT = "com.jounetsumap.worker.ACTION_INSTALL_RESULT";
    private static final int REQ_INSTALL_PERMISSION = 9301;

    private volatile boolean trustedOrigin = false;
    private boolean googleAuthPending = false;
    private boolean resumed = false;
    private boolean pageLoadedOnce = false;
    private String pendingPushUrl = null;
    private NativePhotoGalleryBridge galleryBridge = null;
    private NativeLocationBridge locationBridge = null;
    private NativePushBridge pushBridge = null;
    private NativeShareBridge shareBridge = null;
    private final ExecutorService installExecutor = Executors.newSingleThreadExecutor();
    private long activeApkDownloadId = -1L;
    private long pendingInstallDownloadId = -1L;
    private boolean downloadReceiverRegistered = false;

    private final BroadcastReceiver downloadCompleteReceiver = new BroadcastReceiver() {
        @Override
        public void onReceive(Context context, Intent intent) {
            if (intent == null || !DownloadManager.ACTION_DOWNLOAD_COMPLETE.equals(intent.getAction())) {
                return;
            }
            long id = intent.getLongExtra(DownloadManager.EXTRA_DOWNLOAD_ID, -1L);
            if (id == -1L || id != activeApkDownloadId) {
                return;
            }
            activeApkDownloadId = -1L;
            DownloadManager dm = (DownloadManager) getSystemService(Context.DOWNLOAD_SERVICE);
            if (dm == null) {
                return;
            }
            int status = -1;
            try (Cursor cursor = dm.query(new DownloadManager.Query().setFilterById(id))) {
                if (cursor != null && cursor.moveToFirst()) {
                    int statusIndex = cursor.getColumnIndex(DownloadManager.COLUMN_STATUS);
                    if (statusIndex >= 0) {
                        status = cursor.getInt(statusIndex);
                    }
                }
            } catch (Exception ignored) {
                status = -1;
            }
            if (status != DownloadManager.STATUS_SUCCESSFUL) {
                Toast.makeText(MainActivity.this, "APKのダウンロードに失敗しました", Toast.LENGTH_LONG).show();
                return;
            }
            if (resumed && !isFinishing() && !isDestroyed()) {
                startInstall(id);
            } else {
                Toast.makeText(
                    MainActivity.this,
                    "ダウンロード完了：通知バーまたは「ファイル」からインストールしてください",
                    Toast.LENGTH_LONG
                ).show();
            }
        }
    };

    private void updateTrustedOrigin(String url) {
        trustedOrigin = (url != null && url.startsWith(ALLOWED_ORIGIN_PREFIX));
    }

    public boolean isTrustedOrigin() {
        return trustedOrigin;
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(
            this,
            SystemBarStyle.dark(Color.TRANSPARENT),
            SystemBarStyle.dark(Color.TRANSPARENT)
        );
        WindowInsetsControllerCompat insetsController = WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
        if (insetsController != null) {
            insetsController.setAppearanceLightStatusBars(false);
            insetsController.setAppearanceLightNavigationBars(false);
        }
        View decorView = getWindow().getDecorView();
        if (decorView != null && (decorView.getPaddingLeft() != 0
            || decorView.getPaddingTop() != 0
            || decorView.getPaddingRight() != 0
            || decorView.getPaddingBottom() != 0)) {
            decorView.setPadding(0, 0, 0, 0);
        }
        View contentView = findViewById(android.R.id.content);
        if (contentView != null) {
            contentView.setBackgroundColor(Color.parseColor("#121212"));
            ViewCompat.setOnApplyWindowInsetsListener(contentView, (v, windowInsets) -> {
                Insets bars = windowInsets.getInsets(
                    WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout()
                );
                boolean imeVisible = windowInsets.isVisible(WindowInsetsCompat.Type.ime());
                Insets ime = imeVisible ? windowInsets.getInsets(WindowInsetsCompat.Type.ime()) : Insets.NONE;
                int bottom = Math.max(bars.bottom, ime.bottom);
                if (v.getPaddingLeft() != bars.left
                    || v.getPaddingTop() != bars.top
                    || v.getPaddingRight() != bars.right
                    || v.getPaddingBottom() != bottom) {
                    v.setPadding(bars.left, bars.top, bars.right, bottom);
                    v.requestLayout();
                    WebView wv = getBridge() != null ? getBridge().getWebView() : null;
                    if (wv != null) {
                        wv.post(() -> {
                            wv.requestLayout();
                            wv.invalidate();
                        });
                    }
                }
                return new WindowInsetsCompat.Builder(windowInsets)
                    .setInsets(WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout(), Insets.NONE)
                    .setInsets(WindowInsetsCompat.Type.ime(), Insets.NONE)
                    .setVisible(WindowInsetsCompat.Type.ime(), false)
                    .build();
            });
            ViewCompat.setWindowInsetsAnimationCallback(
                contentView,
                new WindowInsetsAnimationCompat.Callback(WindowInsetsAnimationCompat.Callback.DISPATCH_MODE_CONTINUE_ON_SUBTREE) {
                    @NonNull
                    @Override
                    public WindowInsetsCompat onProgress(
                        @NonNull WindowInsetsCompat insets,
                        @NonNull List<WindowInsetsAnimationCompat> runningAnimations
                    ) {
                        return insets;
                    }

                    @Override
                    public void onEnd(@NonNull WindowInsetsAnimationCompat animation) {
                        if ((animation.getTypeMask() & WindowInsetsCompat.Type.ime()) != 0) {
                            contentView.post(() -> {
                                ViewCompat.requestApplyInsets(contentView);
                                WebView wv = getBridge() != null ? getBridge().getWebView() : null;
                                if (wv != null) {
                                    wv.requestLayout();
                                    wv.invalidate();
                                }
                            });
                        }
                    }
                }
            );
            ViewCompat.requestApplyInsets(contentView);
        }
        ContextCompat.registerReceiver(
            this,
            downloadCompleteReceiver,
            new IntentFilter(DownloadManager.ACTION_DOWNLOAD_COMPLETE),
            ContextCompat.RECEIVER_EXPORTED
        );
        downloadReceiverRegistered = true;
        PassionMapFirebaseMessagingService.ensureNotificationChannel(this);

        if (getBridge() != null) {
            getBridge().addWebViewListener(new WebViewListener() {
                @Override
                public void onPageStarted(WebView webView) {
                    updateTrustedOrigin(webView != null ? webView.getUrl() : null);
                }

                @Override
                public void onPageCommitVisible(WebView view, String url) {
                    updateTrustedOrigin(url);
                }

                @Override
                public void onPageLoaded(WebView webView) {
                    updateTrustedOrigin(webView != null ? webView.getUrl() : null);
                    pageLoadedOnce = true;
                    flushPendingPushNavigation();
                    if (shareBridge != null) {
                        shareBridge.onPageLoaded(webView != null ? webView.getUrl() : null);
                    }
                }
            });
        }

        WebView webView = getBridge() != null ? getBridge().getWebView() : null;
        if (webView != null) {
            webView.getSettings().setAllowFileAccess(false);
            webView.getSettings().setMediaPlaybackRequiresUserGesture(false);
            updateTrustedOrigin(webView.getUrl());
            webView.addJavascriptInterface(new AndroidAuthBridge(), "PassionMapAndroidAuth");
            webView.addJavascriptInterface(new AndroidDownloadBridge(), "PassionMapAndroidDownload");
            webView.addJavascriptInterface(new AndroidUiBridge(), "PassionMapAndroidUi");
            galleryBridge = new NativePhotoGalleryBridge(this, webView, this::isTrustedOrigin);
            webView.addJavascriptInterface(galleryBridge, "PassionMapAndroidGallery");
            locationBridge = new NativeLocationBridge(this, webView, this::isTrustedOrigin);
            webView.addJavascriptInterface(locationBridge, "PassionMapAndroidLocation");
            pushBridge = new NativePushBridge(this, webView, this::isTrustedOrigin);
            webView.addJavascriptInterface(pushBridge, "PassionMapAndroidPush");
            shareBridge = new NativeShareBridge(this, webView, this::isTrustedOrigin);
            webView.addJavascriptInterface(shareBridge, "PassionMapAndroidShare");
            webView.setDownloadListener((url, userAgent, contentDisposition, mimeType, contentLength) -> {
                if (url == null) {
                    return;
                }
                Uri uri;
                try {
                    uri = Uri.parse(url);
                } catch (Exception e) {
                    return;
                }
                if (!"https".equalsIgnoreCase(uri.getScheme())) {
                    return;
                }
                boolean isApk = isApkDownload(url, contentDisposition, mimeType);
                if (isApk) {
                    if (!isTrustedOrigin() || !isAllowedApkUri(uri)) {
                        return;
                    }
                    String guessed = URLUtil.guessFileName(url, contentDisposition, APK_MIME_TYPE);
                    String fileName = sanitizeFileName(guessed, true);
                    startApkDownload(uri, fileName, userAgent);
                    return;
                }
                String guessed = URLUtil.guessFileName(url, contentDisposition, mimeType);
                String fileName = sanitizeFileName(guessed, false);
                startRegularDownload(uri, fileName, mimeType, userAgent);
            });
        }
        Intent launch = getIntent();
        handleInstallResult(launch);
        handleGoogleAuthIntent(launch);
        handlePushNotificationIntent(launch);
        if (shareBridge != null) {
            shareBridge.handleShareIntent(launch);
        }
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, @NonNull String[] permissions, @NonNull int[] grantResults) {
        if (galleryBridge != null && galleryBridge.handlePermissionResult(requestCode, permissions, grantResults)) {
            return;
        }
        if (locationBridge != null && locationBridge.handlePermissionResult(requestCode, permissions, grantResults)) {
            return;
        }
        if (pushBridge != null && pushBridge.handlePermissionResult(requestCode, permissions, grantResults)) {
            return;
        }
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        if (galleryBridge != null && galleryBridge.handleCameraActivityResult(requestCode, resultCode, data)) {
            return;
        }
        if (requestCode == REQ_INSTALL_PERMISSION) {
            long id = pendingInstallDownloadId;
            pendingInstallDownloadId = -1L;
            if (id != -1L) {
                if (getPackageManager().canRequestPackageInstalls()) {
                    installDownloadedApk(id);
                } else {
                    Toast.makeText(
                        MainActivity.this,
                        "APKは「ダウンロード」フォルダに保存されています",
                        Toast.LENGTH_LONG
                    ).show();
                }
            }
            return;
        }
        super.onActivityResult(requestCode, resultCode, data);
    }

    @Override
    public void onDestroy() {
        installExecutor.shutdownNow();
        if (downloadReceiverRegistered) {
            try {
                unregisterReceiver(downloadCompleteReceiver);
            } catch (Exception ignored) {
            }
            downloadReceiverRegistered = false;
        }
        if (galleryBridge != null) {
            galleryBridge.shutdown();
            galleryBridge = null;
        }
        if (locationBridge != null) {
            locationBridge.detach();
            locationBridge = null;
        }
        if (pushBridge != null) {
            pushBridge.detach();
            pushBridge = null;
        }
        if (shareBridge != null) {
            shareBridge.shutdown();
            shareBridge = null;
        }
        super.onDestroy();
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        if (handleInstallResult(intent)) {
            return;
        }
        if (shareBridge != null && shareBridge.handleShareIntent(intent)) {
            return;
        }
        handleGoogleAuthIntent(intent);
        handlePushNotificationIntent(intent);
    }

    @Override
    public void onResume() {
        super.onResume();
        resumed = true;
        View contentView = findViewById(android.R.id.content);
        if (contentView != null) {
            contentView.post(() -> ViewCompat.requestApplyInsets(contentView));
        }
        if (googleAuthPending) {
            WebView webView = getBridge() != null ? getBridge().getWebView() : null;
            if (webView != null) {
                webView.post(() -> webView.evaluateJavascript(
                    "window.__pmNativeGoogleAuthResume && window.__pmNativeGoogleAuthResume();",
                    null
                ));
            }
        }
    }

    @Override
    public void onPause() {
        resumed = false;
        super.onPause();
    }

    private void handleGoogleAuthIntent(Intent intent) {
        Uri data = intent != null ? intent.getData() : null;
        if (data != null && "jounetsumap".equals(data.getScheme()) && "google-auth".equals(data.getHost())) {
            googleAuthPending = false;
            String fragment = data.getFragment();
            if (fragment == null) {
                fragment = data.getEncodedQuery();
            }
            final String quoted = JSONObject.quote(fragment != null ? fragment : "");
            WebView webView = getBridge() != null ? getBridge().getWebView() : null;
            if (webView != null) {
                webView.post(() -> webView.evaluateJavascript(
                    "window.__pmNativeGoogleAuthCallback && window.__pmNativeGoogleAuthCallback(" + quoted + ");",
                    null
                ));
            }
        }
    }

    private String sanitizePushUrl(String rawUrl) {
        if (rawUrl == null) {
            return null;
        }
        String trimmed = rawUrl.trim();
        if (trimmed.isEmpty()) {
            return null;
        }
        if (trimmed.startsWith("/")) {
            return ALLOWED_ORIGIN_PREFIX.substring(0, ALLOWED_ORIGIN_PREFIX.length() - 1) + trimmed;
        }
        if (trimmed.startsWith(ALLOWED_ORIGIN_PREFIX)) {
            return trimmed;
        }
        return null;
    }

    private void handlePushNotificationIntent(Intent intent) {
        if (intent == null) {
            return;
        }
        String rawUrl = intent.getStringExtra(PassionMapFirebaseMessagingService.EXTRA_PUSH_URL);
        if (rawUrl == null || rawUrl.trim().isEmpty()) {
            rawUrl = intent.getStringExtra("url");
        }
        String targetUrl = sanitizePushUrl(rawUrl);
        if (targetUrl == null) {
            return;
        }
        intent.removeExtra(PassionMapFirebaseMessagingService.EXTRA_PUSH_URL);
        intent.removeExtra("url");
        pendingPushUrl = targetUrl;
        if (pageLoadedOnce) {
            flushPendingPushNavigation();
        }
    }

    private void flushPendingPushNavigation() {
        final String targetUrl = pendingPushUrl;
        if (targetUrl == null) {
            return;
        }
        pendingPushUrl = null;
        WebView webView = getBridge() != null ? getBridge().getWebView() : null;
        if (webView != null) {
            webView.post(() -> webView.loadUrl(targetUrl));
        }
    }

    private boolean isAllowedApkUri(Uri uri) {
        if (uri == null || !"https".equals(uri.getScheme())) {
            return false;
        }
        String host = uri.getEncodedAuthority();
        String path = uri.getEncodedPath();
        if (host == null || path == null) {
            return false;
        }
        return ALLOWED_APK_HOST.equals(host) && ALLOWED_APK_PATH.equals(path);
    }

    private boolean isApkDownload(String url, String contentDisposition, String mimeType) {
        if (mimeType != null && APK_MIME_TYPE.equalsIgnoreCase(mimeType.trim())) {
            return true;
        }
        if (contentDisposition != null && contentDisposition.toLowerCase(Locale.ROOT).contains(".apk")) {
            return true;
        }
        if (url != null) {
            try {
                String path = Uri.parse(url).getPath();
                if (path != null && path.toLowerCase(Locale.ROOT).endsWith(".apk")) {
                    return true;
                }
            } catch (Exception ignored) {
            }
        }
        return false;
    }

    private String sanitizeFileName(String rawName, boolean isApk) {
        String fallback = isApk ? "jounetsu-map.apk" : "download";
        if (rawName == null) {
            return fallback;
        }
        String name = rawName.trim();
        int lastSlash = Math.max(name.lastIndexOf('/'), name.lastIndexOf('\\'));
        if (lastSlash >= 0) {
            name = name.substring(lastSlash + 1);
        }
        name = name.replace("..", "");
        name = name.replaceAll("[<>:\"/\\\\|?*\\x00-\\x1F]", "_").trim();
        if (name.isEmpty()) {
            return fallback;
        }
        if (isApk && !name.toLowerCase(Locale.ROOT).endsWith(".apk")) {
            name = name + ".apk";
        }
        return name;
    }

    private void startApkDownload(final Uri uri, final String fileName, final String userAgent) {
        if (!isTrustedOrigin() || !isAllowedApkUri(uri)) {
            return;
        }
        final String safeName = sanitizeFileName(fileName, true);
        runOnUiThread(() -> {
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q
                && ContextCompat.checkSelfPermission(MainActivity.this, Manifest.permission.WRITE_EXTERNAL_STORAGE)
                != PackageManager.PERMISSION_GRANTED) {
                openInExternalBrowser(uri.toString());
                return;
            }
            DownloadManager dm = (DownloadManager) getSystemService(Context.DOWNLOAD_SERVICE);
            if (dm == null) {
                openInExternalBrowser(uri.toString());
                return;
            }
            if (activeApkDownloadId != -1L) {
                boolean inProgress = false;
                try (Cursor cursor = dm.query(new DownloadManager.Query().setFilterById(activeApkDownloadId))) {
                    if (cursor != null && cursor.moveToFirst()) {
                        int idx = cursor.getColumnIndex(DownloadManager.COLUMN_STATUS);
                        int status = idx >= 0 ? cursor.getInt(idx) : -1;
                        inProgress = status == DownloadManager.STATUS_PENDING || status == DownloadManager.STATUS_RUNNING;
                    }
                } catch (Exception ignored) {
                    inProgress = false;
                }
                if (inProgress) {
                    Toast.makeText(MainActivity.this, "APKをダウンロード中です…", Toast.LENGTH_LONG).show();
                    return;
                }
                activeApkDownloadId = -1L;
            }
            try {
                DownloadManager.Request request = new DownloadManager.Request(uri);
                request.setMimeType(APK_MIME_TYPE);
                if (userAgent != null && !userAgent.isEmpty()) {
                    request.addRequestHeader("User-Agent", userAgent);
                }
                request.setTitle(safeName);
                request.setDescription("情熱MAP APKをダウンロード中...");
                request.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
                request.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, safeName);
                activeApkDownloadId = dm.enqueue(request);
                Toast.makeText(
                    MainActivity.this,
                    "APKのダウンロードを開始しました（完了後にインストール画面が開きます）",
                    Toast.LENGTH_LONG
                ).show();
            } catch (Exception e) {
                openInExternalBrowser(uri.toString());
            }
        });
    }

    private void startRegularDownload(final Uri uri, final String fileName, final String mimeType, final String userAgent) {
        if (uri == null || !"https".equalsIgnoreCase(uri.getScheme())) {
            return;
        }
        final String safeName = sanitizeFileName(fileName, false);
        runOnUiThread(() -> {
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q
                && ContextCompat.checkSelfPermission(MainActivity.this, Manifest.permission.WRITE_EXTERNAL_STORAGE)
                != PackageManager.PERMISSION_GRANTED) {
                openInExternalBrowser(uri.toString());
                return;
            }
            try {
                DownloadManager dm = (DownloadManager) getSystemService(Context.DOWNLOAD_SERVICE);
                if (dm == null) {
                    openInExternalBrowser(uri.toString());
                    return;
                }
                DownloadManager.Request request = new DownloadManager.Request(uri);
                if (mimeType != null && !mimeType.trim().isEmpty()) {
                    request.setMimeType(mimeType.trim());
                }
                String cookies = null;
                try {
                    cookies = CookieManager.getInstance().getCookie(uri.toString());
                } catch (Exception ignored) {
                }
                if (cookies != null && !cookies.isEmpty()) {
                    request.addRequestHeader("Cookie", cookies);
                }
                if (userAgent != null && !userAgent.isEmpty()) {
                    request.addRequestHeader("User-Agent", userAgent);
                }
                request.setTitle(safeName);
                request.setDescription("ファイルをダウンロード中...");
                request.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
                request.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, safeName);
                dm.enqueue(request);
                Toast.makeText(MainActivity.this, "ダウンロードを開始しました", Toast.LENGTH_LONG).show();
            } catch (Exception e) {
                openInExternalBrowser(uri.toString());
            }
        });
    }

    private void startInstall(final long downloadId) {
        if (!getPackageManager().canRequestPackageInstalls()) {
            pendingInstallDownloadId = downloadId;
            new AlertDialog.Builder(this)
                .setTitle("インストールの許可が必要です")
                .setMessage("APKを「ダウンロード」フォルダに保存しました。\n\n情熱MAPアプリからそのままインストールするには「この提供元のアプリを許可」をオンにしてください。")
                .setPositiveButton("設定を開く", (d, w) -> {
                    try {
                        startActivityForResult(
                            new Intent(
                                Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                                Uri.fromParts("package", getPackageName(), null)
                            ),
                            REQ_INSTALL_PERMISSION
                        );
                    } catch (ActivityNotFoundException | SecurityException e) {
                        pendingInstallDownloadId = -1L;
                        Toast.makeText(
                            MainActivity.this,
                            "APKは「ダウンロード」フォルダに保存されました。ファイルアプリから開いてインストールしてください",
                            Toast.LENGTH_LONG
                        ).show();
                    }
                })
                .setNegativeButton("閉じる", (d, w) -> pendingInstallDownloadId = -1L)
                .setOnCancelListener(d -> pendingInstallDownloadId = -1L)
                .show();
            return;
        }
        installDownloadedApk(downloadId);
    }

    private void installDownloadedApk(final long downloadId) {
        installExecutor.execute(() -> {
            DownloadManager dm = (DownloadManager) getSystemService(Context.DOWNLOAD_SERVICE);
            if (dm == null) {
                runOnUiThread(() -> Toast.makeText(
                    MainActivity.this,
                    "APKは「ダウンロード」フォルダに保存されました。ファイルアプリから開いてインストールしてください",
                    Toast.LENGTH_LONG
                ).show());
                return;
            }
            PackageInstaller.Session session = null;
            boolean committed = false;
            try (ParcelFileDescriptor pfd = dm.openDownloadedFile(downloadId)) {
                if (pfd == null) {
                    runOnUiThread(() -> Toast.makeText(
                        MainActivity.this,
                        "APKは「ダウンロード」フォルダに保存されました。ファイルアプリから開いてインストールしてください",
                        Toast.LENGTH_LONG
                    ).show());
                    return;
                }
                long statSize = pfd.getStatSize();
                long size = statSize > 0 ? statSize : -1L;
                PackageInstaller installer = getPackageManager().getPackageInstaller();
                PackageInstaller.SessionParams params =
                    new PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL);
                int sessionId = installer.createSession(params);
                session = installer.openSession(sessionId);
                try (FileInputStream in = new FileInputStream(pfd.getFileDescriptor());
                     OutputStream out = session.openWrite("base.apk", 0, size)) {
                    byte[] buffer = new byte[8192];
                    int read;
                    while ((read = in.read(buffer)) != -1) {
                        out.write(buffer, 0, read);
                    }
                    session.fsync(out);
                }
                Intent callback = new Intent(this, MainActivity.class).setAction(ACTION_INSTALL_RESULT);
                int flags = PendingIntent.FLAG_UPDATE_CURRENT
                    | (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S ? PendingIntent.FLAG_MUTABLE : 0);
                PendingIntent pi = PendingIntent.getActivity(this, sessionId, callback, flags);
                session.commit(pi.getIntentSender());
                committed = true;
            } catch (IOException | SecurityException e) {
                runOnUiThread(() -> Toast.makeText(
                    MainActivity.this,
                    "APKは「ダウンロード」フォルダに保存されました。ファイルアプリから開いてインストールしてください",
                    Toast.LENGTH_LONG
                ).show());
            } finally {
                if (session != null) {
                    if (!committed) {
                        try {
                            session.abandon();
                        } catch (Exception ignored) {
                        }
                    }
                    session.close();
                }
            }
        });
    }

    @SuppressWarnings("deprecation")
    private boolean handleInstallResult(Intent intent) {
        if (intent == null || !ACTION_INSTALL_RESULT.equals(intent.getAction())) {
            return false;
        }
        setIntent(new Intent(this, MainActivity.class));
        int status = intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE);
        if (status == PackageInstaller.STATUS_PENDING_USER_ACTION) {
            Intent confirm = Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU
                ? intent.getParcelableExtra(Intent.EXTRA_INTENT, Intent.class)
                : intent.getParcelableExtra(Intent.EXTRA_INTENT);
            if (confirm != null) {
                try {
                    startActivity(confirm);
                } catch (ActivityNotFoundException | SecurityException e) {
                    Toast.makeText(
                        MainActivity.this,
                        "インストール画面を開けませんでした。「ダウンロード」フォルダのAPKから再試行できます",
                        Toast.LENGTH_LONG
                    ).show();
                }
            }
        } else if (status == PackageInstaller.STATUS_SUCCESS) {
            Toast.makeText(MainActivity.this, "APKをインストールしました", Toast.LENGTH_LONG).show();
        } else if (status != PackageInstaller.STATUS_FAILURE_ABORTED) {
            Toast.makeText(
                MainActivity.this,
                "インストールできませんでした。「ダウンロード」フォルダのAPKから再試行できます",
                Toast.LENGTH_LONG
            ).show();
        }
        return true;
    }

    private void openInExternalBrowser(final String url) {
        if (url == null) {
            return;
        }
        Uri uri;
        try {
            uri = Uri.parse(url);
        } catch (Exception e) {
            return;
        }
        if (!"https".equalsIgnoreCase(uri.getScheme())) {
            return;
        }
        try {
            Intent viewIntent = new Intent(Intent.ACTION_VIEW, uri);
            viewIntent.addCategory(Intent.CATEGORY_BROWSABLE);
            viewIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            startActivity(viewIntent);
        } catch (Exception e) {
            try {
                new CustomTabsIntent.Builder().build().launchUrl(MainActivity.this, uri);
            } catch (Exception ignored) {
                Toast.makeText(MainActivity.this, "ブラウザを開けませんでした", Toast.LENGTH_SHORT).show();
            }
        }
    }

    private String getInstalledVersionName() {
        try {
            PackageInfo info = getPackageManager().getPackageInfo(getPackageName(), 0);
            return info != null && info.versionName != null ? info.versionName : "";
        } catch (Exception e) {
            return "";
        }
    }

    private long getInstalledVersionCode() {
        try {
            PackageInfo info = getPackageManager().getPackageInfo(getPackageName(), 0);
            return info != null ? PackageInfoCompat.getLongVersionCode(info) : 0L;
        } catch (Exception e) {
            return 0L;
        }
    }

    private class AndroidDownloadBridge {
        @JavascriptInterface
        public void downloadApk(final String url, final String fileName) {
            if (!isTrustedOrigin() || url == null) {
                return;
            }
            Uri uri;
            try {
                uri = Uri.parse(url);
            } catch (Exception e) {
                return;
            }
            if (!isAllowedApkUri(uri)) {
                return;
            }
            startApkDownload(uri, sanitizeFileName(fileName, true), null);
        }

        @JavascriptInterface
        public void openExternalUrl(final String url) {
            if (!isTrustedOrigin() || url == null || !url.startsWith(ALLOWED_ORIGIN_PREFIX)) {
                return;
            }
            runOnUiThread(() -> openInExternalBrowser(url));
        }

        @JavascriptInterface
        public String getAppVersionName() {
            return getInstalledVersionName();
        }

        @JavascriptInterface
        public long getAppVersionCode() {
            return getInstalledVersionCode();
        }
    }

    private class AndroidAuthBridge {
        @JavascriptInterface
        public void openGoogleAuth(final String url) {
            if (!isTrustedOrigin() || url == null || !url.startsWith(ALLOWED_ORIGIN_PREFIX)) {
                return;
            }
            googleAuthPending = true;
            runOnUiThread(() -> {
                Uri uri = Uri.parse(url);
                try {
                    new CustomTabsIntent.Builder().build().launchUrl(MainActivity.this, uri);
                } catch (Exception e) {
                    try {
                        startActivity(new Intent(Intent.ACTION_VIEW, uri));
                    } catch (Exception ignored) {
                        googleAuthPending = false;
                    }
                }
            });
        }
    }

    private class AndroidUiBridge {
        @JavascriptInterface
        public void refreshInsets() {
            if (!isTrustedOrigin()) {
                return;
            }
            runOnUiThread(() -> {
                View contentView = findViewById(android.R.id.content);
                if (contentView != null) {
                    ViewCompat.requestApplyInsets(contentView);
                }
                WebView wv = getBridge() != null ? getBridge().getWebView() : null;
                if (wv != null) {
                    wv.requestLayout();
                    wv.invalidate();
                }
            });
        }
    }
}

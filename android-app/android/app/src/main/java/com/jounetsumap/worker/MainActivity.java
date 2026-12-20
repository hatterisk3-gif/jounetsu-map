package com.jounetsumap.worker;

import android.Manifest;
import android.app.DownloadManager;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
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
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;
import java.util.Locale;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import org.json.JSONObject;

public class MainActivity extends BridgeActivity {

    private static final String APK_MIME_TYPE = "application/vnd.android.package-archive";
    private static final String ALLOWED_ORIGIN_PREFIX = "https://jounetsu-map.pages.dev/";

    private boolean googleAuthPending = false;
    private NativePhotoGalleryBridge galleryBridge = null;
    private NativeLocationBridge locationBridge = null;
    private final Set<Long> pendingApkDownloadIds = ConcurrentHashMap.newKeySet();
    private boolean downloadReceiverRegistered = false;

    private final BroadcastReceiver downloadCompleteReceiver = new BroadcastReceiver() {
        @Override
        public void onReceive(Context context, Intent intent) {
            if (intent == null || !DownloadManager.ACTION_DOWNLOAD_COMPLETE.equals(intent.getAction())) {
                return;
            }
            long id = intent.getLongExtra(DownloadManager.EXTRA_DOWNLOAD_ID, -1L);
            if (!pendingApkDownloadIds.remove(id)) {
                return;
            }
            DownloadManager dm = (DownloadManager) getSystemService(Context.DOWNLOAD_SERVICE);
            if (dm == null) {
                return;
            }
            boolean succeeded = false;
            Cursor cursor = null;
            try {
                cursor = dm.query(new DownloadManager.Query().setFilterById(id));
                if (cursor != null && cursor.moveToFirst()) {
                    int statusIndex = cursor.getColumnIndex(DownloadManager.COLUMN_STATUS);
                    if (statusIndex >= 0 && cursor.getInt(statusIndex) == DownloadManager.STATUS_SUCCESSFUL) {
                        succeeded = true;
                    }
                }
            } catch (Exception ignored) {
                succeeded = false;
            } finally {
                if (cursor != null) {
                    cursor.close();
                }
            }
            if (!succeeded) {
                Toast.makeText(MainActivity.this, "APKのダウンロードに失敗しました", Toast.LENGTH_LONG).show();
                return;
            }
            Uri apkUri = dm.getUriForDownloadedFile(id);
            if (apkUri != null) {
                try {
                    Intent installIntent = new Intent(Intent.ACTION_VIEW);
                    installIntent.setDataAndType(apkUri, APK_MIME_TYPE);
                    installIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_GRANT_READ_URI_PERMISSION);
                    startActivity(installIntent);
                } catch (Exception e) {
                    Toast.makeText(
                        MainActivity.this,
                        "ダウンロード完了：通知バーまたは「ファイル」からインストールしてください",
                        Toast.LENGTH_LONG
                    ).show();
                }
            } else {
                Toast.makeText(
                    MainActivity.this,
                    "ダウンロード完了：通知バーまたは「ファイル」からインストールしてください",
                    Toast.LENGTH_LONG
                ).show();
            }
        }
    };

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
        View contentView = findViewById(android.R.id.content);
        if (contentView != null) {
            contentView.setBackgroundColor(Color.parseColor("#121212"));
            ViewCompat.setOnApplyWindowInsetsListener(contentView, (v, windowInsets) -> {
                Insets bars = windowInsets.getInsets(
                    WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout()
                );
                Insets ime = windowInsets.getInsets(WindowInsetsCompat.Type.ime());
                int bottom = Math.max(bars.bottom, ime.bottom);
                v.setPadding(bars.left, bars.top, bars.right, bottom);
                return WindowInsetsCompat.CONSUMED;
            });
            ViewCompat.requestApplyInsets(contentView);
        }
        ContextCompat.registerReceiver(
            this,
            downloadCompleteReceiver,
            new IntentFilter(DownloadManager.ACTION_DOWNLOAD_COMPLETE),
            ContextCompat.RECEIVER_EXPORTED
        );
        downloadReceiverRegistered = true;

        WebView webView = getBridge() != null ? getBridge().getWebView() : null;
        if (webView != null) {
            webView.getSettings().setMediaPlaybackRequiresUserGesture(false);
            webView.addJavascriptInterface(new AndroidAuthBridge(), "PassionMapAndroidAuth");
            webView.addJavascriptInterface(new AndroidDownloadBridge(), "PassionMapAndroidDownload");
            galleryBridge = new NativePhotoGalleryBridge(this, webView);
            webView.addJavascriptInterface(galleryBridge, "PassionMapAndroidGallery");
            locationBridge = new NativeLocationBridge(this, webView);
            webView.addJavascriptInterface(locationBridge, "PassionMapAndroidLocation");
            webView.setDownloadListener((url, userAgent, contentDisposition, mimeType, contentLength) -> {
                if (url == null) {
                    return;
                }
                String lowerUrl = url.toLowerCase(Locale.ROOT);
                if (!lowerUrl.startsWith("http://") && !lowerUrl.startsWith("https://")) {
                    return;
                }
                boolean isApk = isApkDownload(url, contentDisposition, mimeType);
                String effectiveMime = isApk ? APK_MIME_TYPE : mimeType;
                String guessed = URLUtil.guessFileName(url, contentDisposition, effectiveMime);
                String fileName = sanitizeFileName(guessed, isApk);
                startNativeDownload(url, fileName, effectiveMime, userAgent, isApk);
            });
        }
        handleGoogleAuthIntent(getIntent());
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, @NonNull String[] permissions, @NonNull int[] grantResults) {
        if (galleryBridge != null && galleryBridge.handlePermissionResult(requestCode, permissions, grantResults)) {
            return;
        }
        if (locationBridge != null && locationBridge.handlePermissionResult(requestCode, permissions, grantResults)) {
            return;
        }
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
    }

    @Override
    public void onDestroy() {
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
        super.onDestroy();
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        handleGoogleAuthIntent(intent);
    }

    @Override
    public void onResume() {
        super.onResume();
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

    private void startNativeDownload(
        final String url,
        final String fileName,
        final String mimeType,
        final String userAgent,
        final boolean isApk
    ) {
        final String safeName = sanitizeFileName(fileName, isApk);
        runOnUiThread(() -> {
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q
                && ContextCompat.checkSelfPermission(MainActivity.this, Manifest.permission.WRITE_EXTERNAL_STORAGE)
                != PackageManager.PERMISSION_GRANTED) {
                openInExternalBrowser(url);
                return;
            }
            try {
                DownloadManager dm = (DownloadManager) getSystemService(Context.DOWNLOAD_SERVICE);
                if (dm == null) {
                    openInExternalBrowser(url);
                    return;
                }
                DownloadManager.Request request = new DownloadManager.Request(Uri.parse(url));
                if (mimeType != null && !mimeType.trim().isEmpty()) {
                    request.setMimeType(mimeType.trim());
                }
                String cookies = null;
                try {
                    cookies = CookieManager.getInstance().getCookie(url);
                } catch (Exception ignored) {
                }
                if (cookies != null && !cookies.isEmpty()) {
                    request.addRequestHeader("Cookie", cookies);
                }
                if (userAgent != null && !userAgent.isEmpty()) {
                    request.addRequestHeader("User-Agent", userAgent);
                }
                request.setTitle(safeName);
                request.setDescription(isApk ? "情熱MAP APKをダウンロード中..." : "ファイルをダウンロード中...");
                request.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
                request.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, safeName);
                long id = dm.enqueue(request);
                if (isApk) {
                    pendingApkDownloadIds.add(id);
                }
                Toast.makeText(
                    MainActivity.this,
                    isApk
                        ? "APKのダウンロードを開始しました（完了後にインストール画面が開きます）"
                        : "ダウンロードを開始しました",
                    Toast.LENGTH_LONG
                ).show();
            } catch (Exception e) {
                openInExternalBrowser(url);
            }
        });
    }

    private void openInExternalBrowser(final String url) {
        Uri uri = Uri.parse(url);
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
            if (url == null || !url.startsWith(ALLOWED_ORIGIN_PREFIX)) {
                return;
            }
            startNativeDownload(url, sanitizeFileName(fileName, true), APK_MIME_TYPE, null, true);
        }

        @JavascriptInterface
        public void openExternalUrl(final String url) {
            if (url == null || !url.startsWith(ALLOWED_ORIGIN_PREFIX)) {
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
            if (url == null || !url.startsWith(ALLOWED_ORIGIN_PREFIX)) {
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
}

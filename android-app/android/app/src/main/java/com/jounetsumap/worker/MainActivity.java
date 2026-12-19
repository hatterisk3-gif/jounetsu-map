package com.jounetsumap.worker;

import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.view.View;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import androidx.activity.EdgeToEdge;
import androidx.activity.SystemBarStyle;
import androidx.annotation.NonNull;
import androidx.browser.customtabs.CustomTabsIntent;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;
import org.json.JSONObject;

public class MainActivity extends BridgeActivity {

    private boolean googleAuthPending = false;
    private NativePhotoGalleryBridge galleryBridge = null;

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
        WebView webView = getBridge() != null ? getBridge().getWebView() : null;
        if (webView != null) {
            webView.addJavascriptInterface(new AndroidAuthBridge(), "PassionMapAndroidAuth");
            galleryBridge = new NativePhotoGalleryBridge(this, webView);
            webView.addJavascriptInterface(galleryBridge, "PassionMapAndroidGallery");
        }
        handleGoogleAuthIntent(getIntent());
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, @NonNull String[] permissions, @NonNull int[] grantResults) {
        if (galleryBridge != null && galleryBridge.handlePermissionResult(requestCode, permissions, grantResults)) {
            return;
        }
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
    }

    @Override
    public void onDestroy() {
        if (galleryBridge != null) {
            galleryBridge.shutdown();
            galleryBridge = null;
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

    private class AndroidAuthBridge {
        @JavascriptInterface
        public void openGoogleAuth(final String url) {
            if (url == null || !url.startsWith("https://jounetsu-map.pages.dev/")) {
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

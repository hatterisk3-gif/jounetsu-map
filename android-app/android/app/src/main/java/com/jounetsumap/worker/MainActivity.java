package com.jounetsumap.worker;

import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import androidx.activity.EdgeToEdge;
import androidx.browser.customtabs.CustomTabsIntent;
import com.getcapacitor.BridgeActivity;
import org.json.JSONObject;

public class MainActivity extends BridgeActivity {

    private boolean googleAuthPending = false;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
        WebView webView = getBridge() != null ? getBridge().getWebView() : null;
        if (webView != null) {
            webView.addJavascriptInterface(new AndroidAuthBridge(), "PassionMapAndroidAuth");
        }
        handleGoogleAuthIntent(getIntent());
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

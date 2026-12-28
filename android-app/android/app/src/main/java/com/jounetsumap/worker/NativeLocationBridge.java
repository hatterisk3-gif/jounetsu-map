package com.jounetsumap.worker;

import android.Manifest;
import android.app.Activity;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.os.Build;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;
import java.util.ArrayList;
import java.util.List;
import java.util.function.BooleanSupplier;
import org.json.JSONObject;

public class NativeLocationBridge {

    public static final int REQ_LOCATION_PERMISSION = 9201;
    public static final int REQ_BG_LOCATION_PERMISSION = 9202;

    private final Activity activity;
    private final BooleanSupplier trustedOriginCheck;
    private WebView webView;
    private volatile String pendingPermCallbackId = null;
    private volatile String pendingBgPermCallbackId = null;

    public NativeLocationBridge(Activity activity, WebView webView, BooleanSupplier trustedOriginCheck) {
        this.activity = activity;
        this.webView = webView;
        this.trustedOriginCheck = trustedOriginCheck;
    }

    private boolean isTrustedOrigin() {
        return trustedOriginCheck != null && trustedOriginCheck.getAsBoolean();
    }

    public void detach() {
        this.webView = null;
    }

    private void deliverCallback(final String callbackId, final String jsonPayload) {
        final WebView target = this.webView;
        if (callbackId == null || target == null) return;
        final String qId = JSONObject.quote(callbackId);
        final String payload = (jsonPayload != null && !jsonPayload.isEmpty()) ? jsonPayload : "{}";
        activity.runOnUiThread(() -> {
            if (this.webView != null) {
                this.webView.evaluateJavascript(
                    "window.__pmAndroidLocationCallback && window.__pmAndroidLocationCallback(" + qId + ", " + payload + ");",
                    null
                );
            }
        });
    }

    private boolean hasFineLocation() {
        return ContextCompat.checkSelfPermission(activity, Manifest.permission.ACCESS_FINE_LOCATION)
            == PackageManager.PERMISSION_GRANTED;
    }

    private boolean hasBackgroundLocation() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) {
            return hasFineLocation();
        }
        return ContextCompat.checkSelfPermission(activity, Manifest.permission.ACCESS_BACKGROUND_LOCATION)
            == PackageManager.PERMISSION_GRANTED;
    }

    private boolean hasNotificationPermission() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) {
            return true;
        }
        return ContextCompat.checkSelfPermission(activity, Manifest.permission.POST_NOTIFICATIONS)
            == PackageManager.PERMISSION_GRANTED;
    }

    private JSONObject buildStatusJson() {
        JSONObject obj = new JSONObject();
        SharedPreferences prefs = activity.getSharedPreferences(BackgroundLocationService.PREFS_NAME, Activity.MODE_PRIVATE);
        try {
            obj.put("running", BackgroundLocationService.isRunning(activity));
            obj.put("hasFineLocation", hasFineLocation());
            obj.put("hasBackgroundLocation", hasBackgroundLocation());
            obj.put("hasNotificationPermission", hasNotificationPermission());
            obj.put("queueSize", BackgroundLocationService.getQueueSize(activity));
            obj.put("mode", prefs.getString(BackgroundLocationService.KEY_MODE, "moving"));
            obj.put("lastSampleAt", prefs.getLong(BackgroundLocationService.KEY_LAST_SAMPLE_AT, 0L));
            obj.put("lastFlushAt", prefs.getLong(BackgroundLocationService.KEY_LAST_FLUSH_AT, 0L));
            obj.put("tokenExpiresAt", prefs.getLong(BackgroundLocationService.KEY_TOKEN_EXPIRES_AT, 0L));
            obj.put("stopAt", BackgroundLocationService.getStopAt(activity));
            obj.put("userName", prefs.getString(BackgroundLocationService.KEY_USER_NAME, ""));
        } catch (Exception ignored) {
        }
        return obj;
    }

    @JavascriptInterface
    public boolean isSupported() {
        return true;
    }

    @JavascriptInterface
    public String getStatus() {
        if (!isTrustedOrigin()) {
            return "{}";
        }
        return buildStatusJson().toString();
    }

    @JavascriptInterface
    public void requestPermissions(final String callbackId) {
        if (!isTrustedOrigin()) {
            return;
        }
        List<String> needed = new ArrayList<>();
        if (!hasFineLocation()) {
            needed.add(Manifest.permission.ACCESS_FINE_LOCATION);
            needed.add(Manifest.permission.ACCESS_COARSE_LOCATION);
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU && !hasNotificationPermission()) {
            needed.add(Manifest.permission.POST_NOTIFICATIONS);
        }
        if (needed.isEmpty()) {
            deliverCallback(callbackId, buildStatusJson().toString());
            return;
        }
        pendingPermCallbackId = callbackId;
        final String[] perms = needed.toArray(new String[0]);
        activity.runOnUiThread(() ->
            ActivityCompat.requestPermissions(activity, perms, REQ_LOCATION_PERMISSION)
        );
    }

    @JavascriptInterface
    public void requestBackgroundPermission(final String callbackId) {
        if (!isTrustedOrigin()) {
            return;
        }
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q || !hasFineLocation() || hasBackgroundLocation()) {
            deliverCallback(callbackId, buildStatusJson().toString());
            return;
        }
        pendingBgPermCallbackId = callbackId;
        activity.runOnUiThread(() ->
            ActivityCompat.requestPermissions(
                activity,
                new String[] { Manifest.permission.ACCESS_BACKGROUND_LOCATION },
                REQ_BG_LOCATION_PERMISSION
            )
        );
    }

    public boolean handlePermissionResult(int requestCode, String[] permissions, int[] grantResults) {
        if (requestCode == REQ_LOCATION_PERMISSION) {
            String cbId = pendingPermCallbackId;
            pendingPermCallbackId = null;
            if (cbId != null) {
                deliverCallback(cbId, buildStatusJson().toString());
            }
            return true;
        }
        if (requestCode == REQ_BG_LOCATION_PERMISSION) {
            String cbId = pendingBgPermCallbackId;
            pendingBgPermCallbackId = null;
            if (cbId != null) {
                deliverCallback(cbId, buildStatusJson().toString());
            }
            return true;
        }
        return false;
    }

    @JavascriptInterface
    public boolean startTracking(final String configJson) {
        if (!isTrustedOrigin()) {
            return false;
        }
        if (configJson != null && !configJson.trim().isEmpty()) {
            try {
                JSONObject obj = new JSONObject(configJson);
                String supabaseUrl = obj.optString("supabaseUrl", "").trim();
                if (!supabaseUrl.isEmpty() && !BackgroundLocationService.isAllowedSupabaseUrl(supabaseUrl)) {
                    return false;
                }
            } catch (Exception e) {
                return false;
            }
        }
        if (!hasFineLocation()) {
            return false;
        }
        try {
            Intent intent = new Intent(activity, BackgroundLocationService.class);
            intent.setAction(BackgroundLocationService.ACTION_START);
            intent.putExtra(BackgroundLocationService.EXTRA_CONFIG_JSON, configJson != null ? configJson : "{}");
            ContextCompat.startForegroundService(activity, intent);
            return true;
        } catch (Exception e) {
            return false;
        }
    }

    @JavascriptInterface
    public void updateToken(final String token, final double expiresAtMs) {
        if (!isTrustedOrigin()) {
            return;
        }
        if (!BackgroundLocationService.isRunning(activity)) {
            return;
        }
        try {
            Intent intent = new Intent(activity, BackgroundLocationService.class);
            intent.setAction(BackgroundLocationService.ACTION_UPDATE_TOKEN);
            intent.putExtra(BackgroundLocationService.EXTRA_TRACKING_TOKEN, token != null ? token : "");
            intent.putExtra(BackgroundLocationService.EXTRA_TOKEN_EXPIRES_AT, (long) expiresAtMs);
            ContextCompat.startForegroundService(activity, intent);
        } catch (Exception ignored) {
            SharedPreferences prefs = activity.getSharedPreferences(BackgroundLocationService.PREFS_NAME, Activity.MODE_PRIVATE);
            prefs.edit()
                .putString(BackgroundLocationService.KEY_TRACKING_TOKEN, token != null ? token : "")
                .putLong(BackgroundLocationService.KEY_TOKEN_EXPIRES_AT, (long) expiresAtMs)
                .apply();
        }
    }

    @JavascriptInterface
    public void setStopAt(final double epochMs) {
        if (!isTrustedOrigin()) {
            return;
        }
        long stopAt = TrackingStopTime.normalize(epochMs);
        BackgroundLocationService.saveStopAt(activity, stopAt);
        try {
            // Always go through the service so this stays ordered after a startTracking() that is still being delivered.
            Intent intent = new Intent(activity, BackgroundLocationService.class);
            intent.setAction(BackgroundLocationService.ACTION_SET_STOP_AT);
            intent.putExtra(BackgroundLocationService.EXTRA_STOP_AT, stopAt);
            activity.startService(intent);
        } catch (Exception ignored) {
        }
    }

    @JavascriptInterface
    public void stopTracking(final boolean flushFirst) {
        if (!isTrustedOrigin()) {
            return;
        }
        try {
            Intent intent = new Intent(activity, BackgroundLocationService.class);
            intent.setAction(BackgroundLocationService.ACTION_STOP);
            intent.putExtra(BackgroundLocationService.EXTRA_FLUSH_FIRST, flushFirst);
            activity.startService(intent);
        } catch (Exception ignored) {
            SharedPreferences prefs = activity.getSharedPreferences(BackgroundLocationService.PREFS_NAME, Activity.MODE_PRIVATE);
            prefs.edit().putBoolean(BackgroundLocationService.KEY_RUNNING, false).apply();
        }
    }

    @JavascriptInterface
    public void flushNow() {
        if (!isTrustedOrigin()) {
            return;
        }
        try {
            Intent intent = new Intent(activity, BackgroundLocationService.class);
            intent.setAction(BackgroundLocationService.ACTION_FLUSH_NOW);
            if (BackgroundLocationService.isRunning(activity)) {
                ContextCompat.startForegroundService(activity, intent);
            } else {
                activity.startService(intent);
            }
        } catch (Exception ignored) {
        }
    }

    @JavascriptInterface
    public String drainQueueJson(final int maxCount) {
        if (!isTrustedOrigin()) {
            return "[]";
        }
        return BackgroundLocationService.peekQueueJson(activity, maxCount);
    }

    @JavascriptInterface
    public void ackQueueIds(final String idsJson) {
        if (!isTrustedOrigin()) {
            return;
        }
        BackgroundLocationService.removeQueueIds(activity, idsJson);
    }
}

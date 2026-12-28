package com.jounetsumap.guide;

import android.Manifest;
import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import androidx.core.app.ActivityCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.ContextCompat;
import com.google.firebase.FirebaseApp;
import com.google.firebase.messaging.FirebaseMessaging;
import java.lang.ref.WeakReference;
import java.util.function.BooleanSupplier;
import org.json.JSONObject;

public class NativePushBridge {

    public static final int REQ_PUSH_PERMISSION = 9211;
    private static volatile WeakReference<NativePushBridge> activeInstance = null;

    private final Activity activity;
    private final BooleanSupplier trustedOriginCheck;
    private WebView webView;
    private volatile String pendingPermCallbackId = null;

    public NativePushBridge(Activity activity, WebView webView, BooleanSupplier trustedOriginCheck) {
        this.activity = activity;
        this.webView = webView;
        this.trustedOriginCheck = trustedOriginCheck;
        activeInstance = new WeakReference<>(this);
    }

    public static void notifyTokenRefreshed(final String token) {
        if (token == null || token.trim().isEmpty()) {
            return;
        }
        WeakReference<NativePushBridge> ref = activeInstance;
        NativePushBridge instance = ref != null ? ref.get() : null;
        if (instance == null) {
            return;
        }
        final WebView target = instance.webView;
        if (target == null) {
            return;
        }
        final String quoted = JSONObject.quote(token.trim());
        instance.activity.runOnUiThread(() -> {
            if (instance.webView != null && instance.isTrustedOrigin()) {
                instance.webView.evaluateJavascript(
                    "window.__pmAndroidPushTokenRefresh && window.__pmAndroidPushTokenRefresh(" + quoted + ");",
                    null
                );
            }
        });
    }

    private boolean isTrustedOrigin() {
        return trustedOriginCheck != null && trustedOriginCheck.getAsBoolean();
    }

    public void detach() {
        this.webView = null;
        WeakReference<NativePushBridge> ref = activeInstance;
        if (ref != null && ref.get() == this) {
            activeInstance = null;
        }
    }

    private SharedPreferences getPrefs() {
        return activity.getSharedPreferences(PassionMapFirebaseMessagingService.PREFS_NAME, Context.MODE_PRIVATE);
    }

    private boolean isFirebaseConfigured() {
        Context appCtx = activity.getApplicationContext();
        try {
            if (!FirebaseApp.getApps(appCtx).isEmpty()) {
                return true;
            }
            FirebaseApp initialized = FirebaseApp.initializeApp(appCtx);
            return initialized != null && !FirebaseApp.getApps(appCtx).isEmpty();
        } catch (Throwable ignored) {
            return false;
        }
    }

    private boolean hasPostNotificationsPermission() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) {
            return true;
        }
        return ContextCompat.checkSelfPermission(activity, Manifest.permission.POST_NOTIFICATIONS)
            == PackageManager.PERMISSION_GRANTED;
    }

    private boolean areNotificationsEnabled() {
        try {
            return NotificationManagerCompat.from(activity).areNotificationsEnabled();
        } catch (Exception ignored) {
            return true;
        }
    }

    private String getPermissionState() {
        boolean osEnabled = areNotificationsEnabled();
        boolean runtimeGranted = hasPostNotificationsPermission();
        if (runtimeGranted && osEnabled) {
            return "granted";
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU && !runtimeGranted) {
            boolean requested = getPrefs().getBoolean(PassionMapFirebaseMessagingService.KEY_PERM_REQUESTED, false);
            return requested ? "denied" : "prompt";
        }
        return "denied";
    }

    private void deliverCallback(final String callbackId, final JSONObject payload) {
        final WebView target = this.webView;
        if (callbackId == null || target == null) {
            return;
        }
        final String qId = JSONObject.quote(callbackId);
        final String json = payload != null ? payload.toString() : "{}";
        activity.runOnUiThread(() -> {
            if (this.webView != null && isTrustedOrigin()) {
                this.webView.evaluateJavascript(
                    "window.__pmAndroidPushCallback && window.__pmAndroidPushCallback(" + qId + ", " + json + ");",
                    null
                );
            }
        });
    }

    private JSONObject buildStatusJson() {
        JSONObject obj = new JSONObject();
        try {
            obj.put("supported", true);
            obj.put("configured", isFirebaseConfigured());
            obj.put("permission", getPermissionState());
            obj.put("notificationsEnabled", areNotificationsEnabled());
            obj.put("token", getPrefs().getString(PassionMapFirebaseMessagingService.KEY_LAST_TOKEN, ""));
            obj.put("appId", activity.getPackageName());
            obj.put("deviceModel", Build.MODEL != null ? Build.MODEL : "");
            obj.put("osVersion", Build.VERSION.RELEASE != null ? Build.VERSION.RELEASE : "");
        } catch (Exception ignored) {
        }
        return obj;
    }

    private void fetchFcmToken(final String callbackId) {
        if (!isFirebaseConfigured()) {
            JSONObject err = new JSONObject();
            try {
                err.put("ok", false);
                err.put("configured", false);
                err.put("permission", getPermissionState());
                err.put("error", "not_configured");
                err.put("message", "このAPKにはFirebase設定が含まれていません");
            } catch (Exception ignored) {
            }
            deliverCallback(callbackId, err);
            return;
        }
        try {
            FirebaseMessaging.getInstance().getToken().addOnCompleteListener(task -> {
                JSONObject res = new JSONObject();
                try {
                    if (task.isSuccessful() && task.getResult() != null && !task.getResult().trim().isEmpty()) {
                        String token = task.getResult().trim();
                        getPrefs().edit().putString(PassionMapFirebaseMessagingService.KEY_LAST_TOKEN, token).apply();
                        res.put("ok", true);
                        res.put("token", token);
                        res.put("appId", activity.getPackageName());
                        res.put("permission", getPermissionState());
                        res.put("configured", true);
                    } else {
                        String msg = task.getException() != null && task.getException().getMessage() != null
                            ? task.getException().getMessage()
                            : "FCMトークンの取得に失敗しました";
                        res.put("ok", false);
                        res.put("configured", true);
                        res.put("permission", getPermissionState());
                        res.put("error", "token_error");
                        res.put("message", msg);
                    }
                } catch (Exception ignored) {
                }
                deliverCallback(callbackId, res);
            });
        } catch (Throwable t) {
            JSONObject res = new JSONObject();
            try {
                res.put("ok", false);
                res.put("configured", isFirebaseConfigured());
                res.put("permission", getPermissionState());
                res.put("error", "token_exception");
                res.put("message", t.getMessage() != null ? t.getMessage() : "FCMトークンの取得中にエラーが発生しました");
            } catch (Exception ignored) {
            }
            deliverCallback(callbackId, res);
        }
    }

    @JavascriptInterface
    public boolean isSupported() {
        return true;
    }

    @JavascriptInterface
    public String getAppId() {
        if (!isTrustedOrigin()) {
            return "";
        }
        return activity.getPackageName();
    }

    @JavascriptInterface
    public String getStatus() {
        if (!isTrustedOrigin()) {
            return "{}";
        }
        return buildStatusJson().toString();
    }

    @JavascriptInterface
    public void requestPermissionAndGetToken(final String callbackId) {
        if (!isTrustedOrigin()) {
            return;
        }
        if (!isFirebaseConfigured()) {
            JSONObject res = new JSONObject();
            try {
                res.put("ok", false);
                res.put("configured", false);
                res.put("permission", getPermissionState());
                res.put("error", "not_configured");
                res.put("message", "このAPKにはFirebase設定が含まれていません");
            } catch (Exception ignored) {
            }
            deliverCallback(callbackId, res);
            return;
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU && !hasPostNotificationsPermission()) {
            getPrefs().edit().putBoolean(PassionMapFirebaseMessagingService.KEY_PERM_REQUESTED, true).apply();
            pendingPermCallbackId = callbackId;
            activity.runOnUiThread(() ->
                ActivityCompat.requestPermissions(
                    activity,
                    new String[] { Manifest.permission.POST_NOTIFICATIONS },
                    REQ_PUSH_PERMISSION
                )
            );
            return;
        }
        if (!areNotificationsEnabled()) {
            JSONObject res = new JSONObject();
            try {
                res.put("ok", false);
                res.put("configured", true);
                res.put("permission", "denied");
                res.put("error", "notifications_disabled");
                res.put("message", "端末の通知設定でJMGuideの通知がOFFになっています");
            } catch (Exception ignored) {
            }
            deliverCallback(callbackId, res);
            return;
        }
        fetchFcmToken(callbackId);
    }

    @JavascriptInterface
    public void getToken(final String callbackId) {
        if (!isTrustedOrigin()) {
            return;
        }
        if (!isFirebaseConfigured()) {
            JSONObject res = new JSONObject();
            try {
                res.put("ok", false);
                res.put("configured", false);
                res.put("permission", getPermissionState());
                res.put("error", "not_configured");
            } catch (Exception ignored) {
            }
            deliverCallback(callbackId, res);
            return;
        }
        if (!"granted".equals(getPermissionState())) {
            JSONObject res = new JSONObject();
            try {
                res.put("ok", false);
                res.put("configured", true);
                res.put("permission", getPermissionState());
                res.put("error", "permission_required");
            } catch (Exception ignored) {
            }
            deliverCallback(callbackId, res);
            return;
        }
        fetchFcmToken(callbackId);
    }

    @JavascriptInterface
    public void openSystemNotificationSettings() {
        if (!isTrustedOrigin()) {
            return;
        }
        activity.runOnUiThread(() -> {
            try {
                Intent intent;
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    intent = new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS)
                        .putExtra(Settings.EXTRA_APP_PACKAGE, activity.getPackageName());
                } else {
                    intent = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS)
                        .setData(Uri.fromParts("package", activity.getPackageName(), null));
                }
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                activity.startActivity(intent);
            } catch (Exception ignored) {
            }
        });
    }

    public boolean handlePermissionResult(int requestCode, String[] permissions, int[] grantResults) {
        if (requestCode != REQ_PUSH_PERMISSION) {
            return false;
        }
        String cbId = pendingPermCallbackId;
        pendingPermCallbackId = null;
        if (cbId == null) {
            return true;
        }
        if (hasPostNotificationsPermission() && areNotificationsEnabled()) {
            fetchFcmToken(cbId);
        } else {
            JSONObject res = new JSONObject();
            try {
                res.put("ok", false);
                res.put("configured", isFirebaseConfigured());
                res.put("permission", getPermissionState());
                res.put("error", "permission_denied");
                res.put("message", "通知の許可が得られませんでした。端末の設定から通知を許可してください");
            } catch (Exception ignored) {
            }
            deliverCallback(cbId, res);
        }
        return true;
    }
}

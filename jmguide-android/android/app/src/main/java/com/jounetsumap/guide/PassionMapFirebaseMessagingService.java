package com.jounetsumap.guide;

import android.Manifest;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.os.Build;
import androidx.annotation.NonNull;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.ContextCompat;
import com.google.firebase.messaging.FirebaseMessagingService;
import com.google.firebase.messaging.RemoteMessage;
import java.util.Map;

public class PassionMapFirebaseMessagingService extends FirebaseMessagingService {

    public static final String CHANNEL_ID = "jounetsumap_alerts";
    public static final String CHANNEL_NAME = "JMGuide 通知";
    public static final String PREFS_NAME = "pm_native_push_prefs";
    public static final String KEY_LAST_TOKEN = "lastToken";
    public static final String KEY_PERM_REQUESTED = "permissionRequested";
    public static final String EXTRA_PUSH_URL = "pm_push_url";
    public static final String EXTRA_PUSH_RULE_KEY = "pm_push_rule_key";

    public static void ensureNotificationChannel(Context context) {
        if (context == null || Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
            return;
        }
        NotificationManager nm = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) {
            return;
        }
        NotificationChannel existing = nm.getNotificationChannel(CHANNEL_ID);
        if (existing != null) {
            return;
        }
        NotificationChannel channel = new NotificationChannel(
            CHANNEL_ID,
            CHANNEL_NAME,
            NotificationManager.IMPORTANCE_HIGH
        );
        channel.setDescription("リマインダー・出荷締切・作業連絡・気象アラートなどの通知");
        channel.enableVibration(true);
        channel.setShowBadge(true);
        nm.createNotificationChannel(channel);
    }

    @Override
    public void onNewToken(@NonNull String token) {
        super.onNewToken(token);
        SharedPreferences prefs = getSharedPreferences(PREFS_NAME, MODE_PRIVATE);
        prefs.edit().putString(KEY_LAST_TOKEN, token).apply();
        NativePushBridge.notifyTokenRefreshed(token);
    }

    @Override
    public void onMessageReceived(@NonNull RemoteMessage remoteMessage) {
        super.onMessageReceived(remoteMessage);
        ensureNotificationChannel(this);

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU
            && ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS)
                != PackageManager.PERMISSION_GRANTED) {
            return;
        }

        Map<String, String> data = remoteMessage.getData();
        RemoteMessage.Notification notif = remoteMessage.getNotification();

        String title = data != null ? data.get("title") : null;
        if ((title == null || title.trim().isEmpty()) && notif != null) {
            title = notif.getTitle();
        }
        if (title == null || title.trim().isEmpty()) {
            title = "JMGuide お知らせ";
        }

        String body = data != null ? data.get("body") : null;
        if ((body == null || body.trim().isEmpty()) && notif != null) {
            body = notif.getBody();
        }
        if (body == null) {
            body = "";
        }

        String url = data != null ? data.get("url") : null;
        String tag = data != null ? data.get("tag") : null;
        if (tag == null || tag.trim().isEmpty()) {
            tag = notif != null && notif.getTag() != null && !notif.getTag().trim().isEmpty()
                ? notif.getTag().trim()
                : "passionmap-notice";
        }
        String ruleKey = data != null ? data.get("ruleKey") : null;

        Intent launch = new Intent(this, MainActivity.class);
        launch.addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        if (url != null && !url.trim().isEmpty()) {
            launch.putExtra(EXTRA_PUSH_URL, url.trim());
        }
        if (ruleKey != null && !ruleKey.trim().isEmpty()) {
            launch.putExtra(EXTRA_PUSH_RULE_KEY, ruleKey.trim());
        }

        int notifId = (tag.hashCode() & 0x7fffffff);
        if (notifId == 0) {
            notifId = 5102;
        }
        int piFlags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            piFlags |= PendingIntent.FLAG_IMMUTABLE;
        }
        PendingIntent contentIntent = PendingIntent.getActivity(this, notifId, launch, piFlags);

        NotificationCompat.Builder builder = new NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_stat_notification)
            .setColor(ContextCompat.getColor(this, R.color.notification_accent))
            .setContentTitle(title)
            .setContentText(body)
            .setStyle(new NotificationCompat.BigTextStyle().bigText(body))
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setDefaults(NotificationCompat.DEFAULT_ALL)
            .setAutoCancel(true)
            .setContentIntent(contentIntent);

        try {
            NotificationManagerCompat.from(this).notify(tag, notifId, builder.build());
        } catch (SecurityException ignored) {
        }
    }
}

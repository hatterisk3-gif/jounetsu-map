package com.jounetsumap.worker;

import android.Manifest;
import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.content.pm.ServiceInfo;
import android.location.Location;
import android.location.LocationListener;
import android.location.LocationManager;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import android.os.SystemClock;
import android.util.Base64;
import androidx.annotation.NonNull;
import androidx.annotation.Nullable;
import androidx.core.app.NotificationCompat;
import androidx.core.content.ContextCompat;
import java.io.BufferedReader;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TimeZone;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

public class BackgroundLocationService extends Service {

    public static final String PREFS_NAME = "pm_bg_location_prefs";
    public static final String ALLOWED_SUPABASE_URL = "https://datskgzskdtfweqtcxcc.supabase.co";
    private static final String QUEUE_FILE_NAME = "bg_tracking_queue.json";
    private static final String QUEUE_TMP_FILE_NAME = "bg_tracking_queue.json.tmp";

    public static final String ACTION_START = "com.jounetsumap.worker.action.BG_LOC_START";
    public static final String ACTION_STOP = "com.jounetsumap.worker.action.BG_LOC_STOP";
    public static final String ACTION_SAMPLE_TICK = "com.jounetsumap.worker.action.BG_LOC_TICK";
    public static final String ACTION_UPDATE_TOKEN = "com.jounetsumap.worker.action.BG_LOC_UPDATE_TOKEN";
    public static final String ACTION_FLUSH_NOW = "com.jounetsumap.worker.action.BG_LOC_FLUSH";
    public static final String ACTION_SET_STOP_AT = "com.jounetsumap.worker.action.BG_LOC_SET_STOP_AT";

    public static final String EXTRA_CONFIG_JSON = "config_json";
    public static final String EXTRA_TRACKING_TOKEN = "tracking_token";
    public static final String EXTRA_TOKEN_EXPIRES_AT = "token_expires_at";
    public static final String EXTRA_FLUSH_FIRST = "flush_first";
    public static final String EXTRA_STOP_AT = "stop_at";

    public static final String KEY_RUNNING = "running";
    public static final String KEY_STARTED_AT = "startedAt";
    public static final String KEY_USER_NAME = "userName";
    public static final String KEY_ORG_ID = "orgId";
    public static final String KEY_SUPABASE_URL = "supabaseUrl";
    public static final String KEY_ANON_KEY = "anonKey";
    public static final String KEY_TRACKING_TOKEN = "trackingToken";
    public static final String KEY_TOKEN_EXPIRES_AT = "tokenExpiresAt";
    public static final String KEY_LAST_LAT = "lastLat";
    public static final String KEY_LAST_LNG = "lastLng";
    public static final String KEY_HAS_LAST_POS = "hasLastPos";
    public static final String KEY_STATIONARY_STREAK = "stationaryStreak";
    public static final String KEY_MODE = "mode";
    public static final String KEY_LAST_SAMPLE_AT = "lastSampleAt";
    public static final String KEY_LAST_FLUSH_AT = "lastFlushAt";
    public static final String KEY_STOP_AT = "stopAt";
    /** 交代した前の作業者の送信トークン {userName: {token, expiresAt}}。未送信分がなくなれば消す。 */
    static final String KEY_FORMER_TOKENS = "formerTokens";
    /** v1.11 以前に溜まった、userName を持たない位置の記録者。 */
    static final String KEY_LEGACY_QUEUE_USER = "legacyQueueUser";
    static final String POINT_USER_NAME = "userName";

    private static final String CHANNEL_ID = "jounetsumap_bg_location";
    private static final int NOTIFICATION_ID = 4101;
    private static final int REQ_TICK_ALARM = 4102;
    private static final int REQ_OPEN_APP = 4103;

    public static final long MOVING_INTERVAL_MS = 2L * 60L * 1000L; // 2分
    public static final long STAY_INTERVAL_MS = 10L * 60L * 1000L;  // 10分
    public static final long FLUSH_INTERVAL_MS = 15L * 60L * 1000L; // 15分
    private static final int FLUSH_BATCH_THRESHOLD = 12;
    private static final double MOVE_THRESHOLD_METERS = 35.0;
    private static final int STAY_STREAK_TO_SLOW = 2;
    private static final long SAMPLE_TIMEOUT_MS = 15_000L;
    private static final long WAKE_LOCK_TIMEOUT_MS = 25_000L;
    private static final long STOP_FLUSH_WAKE_LOCK_TIMEOUT_MS = 120_000L;
    private static final float GOOD_ACCURACY_METERS = 35.0f;
    private static final float MAX_ACCEPTABLE_ACCURACY_METERS = 120.0f;
    public static final long MAX_RUN_DURATION_MS = 24L * 60L * 60L * 1000L; // 24時間
    static final int MAX_QUEUE_SIZE_PER_USER = 2000;
    private static final int MAX_FLUSH_BATCH = 200;

    /** 位置キューと、作業者ごとの送信トークンを守る。 */
    private static final Object QUEUE_LOCK = new Object();

    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private final ExecutorService networkExecutor = Executors.newSingleThreadExecutor();
    private final AtomicBoolean sampling = new AtomicBoolean(false);
    private final AtomicBoolean flushing = new AtomicBoolean(false);
    private final AtomicBoolean stopping = new AtomicBoolean(false);

    private LocationManager locationManager = null;
    private final List<LocationListener> activeListeners = new ArrayList<>();
    private Runnable sampleTimeoutRunnable = null;
    private Location bestCandidateLocation = null;
    private PowerManager.WakeLock activeWakeLock = null;

    // 以下はメインスレッドからのみ参照する
    private final Runnable stopAtRunnable = this::onStopAtTimer;
    private int lastStartId = 0;
    private int stopGeneration = 0;
    private boolean stopFlushPending = false;
    private boolean inForeground = false;
    private long nextTickElapsedMs = 0L;

    @Nullable
    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    @Override
    public void onCreate() {
        super.onCreate();
        locationManager = (LocationManager) getSystemService(Context.LOCATION_SERVICE);
        ensureNotificationChannel();
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        lastStartId = startId;
        String action = intent != null ? intent.getAction() : ACTION_SAMPLE_TICK;
        if (action == null || action.isEmpty()) {
            action = ACTION_SAMPLE_TICK;
        }

        if (ACTION_STOP.equals(action)) {
            boolean flushFirst = intent == null || intent.getBooleanExtra(EXTRA_FLUSH_FIRST, true);
            handleStop(flushFirst);
            return START_NOT_STICKY;
        }

        if (ACTION_START.equals(action)) {
            stopping.set(false);
            // 直前の停止処理（送信待ち）が残っていても、新しい記録を終了させない
            stopGeneration++;
            stopFlushPending = false;
            String configJson = intent != null ? intent.getStringExtra(EXTRA_CONFIG_JSON) : null;
            if (!saveStartConfig(configJson)) {
                stopSelf();
                return START_NOT_STICKY;
            }
            if (!promoteToForeground()) {
                markStopped();
                stopSelf();
                return START_NOT_STICKY;
            }
            performOneShotSample();
            return START_STICKY;
        }

        if (ACTION_UPDATE_TOKEN.equals(action)) {
            String token = intent != null ? intent.getStringExtra(EXTRA_TRACKING_TOKEN) : "";
            long expiresAt = intent != null ? intent.getLongExtra(EXTRA_TOKEN_EXPIRES_AT, 0L) : 0L;
            saveCurrentUserToken(this, token, expiresAt);
            boolean promoted = promoteToForeground();
            if (endIfNotRecording()) {
                return START_NOT_STICKY;
            }
            if (!promoted) {
                markStopped();
                stopSelf();
                return START_NOT_STICKY;
            }
            if (getQueueSize(this) > 0) {
                flushQueueAsync();
            }
            return START_STICKY;
        }

        if (ACTION_FLUSH_NOW.equals(action)) {
            promoteToForeground();
            if (endIfNotRecording()) {
                return START_NOT_STICKY;
            }
            flushQueueAsync();
            return START_STICKY;
        }

        if (ACTION_SET_STOP_AT.equals(action)) {
            saveStopAt(this, intent.getLongExtra(EXTRA_STOP_AT, TrackingStopTime.NONE));
            if (!isMarkedRunning(this)) {
                if (!stopFlushPending) finishStop();
                return START_NOT_STICKY;
            }
            if (endIfNotRecording()) {
                return START_NOT_STICKY;
            }
            if (inForeground) {
                updateNotification();
            } else if (!promoteToForeground()) {
                markStopped();
                stopSelf();
                return START_NOT_STICKY;
            }
            applyStopAtChange();
            return START_STICKY;
        }

        // ACTION_SAMPLE_TICK or null (system restart / boot)
        // startForegroundService() で起動されるため、停止する場合も先に startForeground() を呼ぶ
        boolean promoted = promoteToForeground();
        if (endIfNotRecording()) {
            return START_NOT_STICKY;
        }
        if (!hasFineLocationPermission(this)) {
            handleStop(false);
            return START_NOT_STICKY;
        }
        if (!promoted) {
            markStopped();
            stopSelf();
            return START_NOT_STICKY;
        }
        performOneShotSample();
        return START_STICKY;
    }

    @Override
    public void onDestroy() {
        mainHandler.removeCallbacks(stopAtRunnable);
        cancelActiveSample();
        releaseWakeLock();
        networkExecutor.shutdownNow();
        super.onDestroy();
    }

    private boolean saveStartConfig(String configJson) {
        synchronized (QUEUE_LOCK) {
            return saveStartConfigLocked(configJson);
        }
    }

    private boolean saveStartConfigLocked(String configJson) {
        SharedPreferences prefs = getSharedPreferences(PREFS_NAME, MODE_PRIVATE);
        SharedPreferences.Editor editor = prefs.edit();
        long now = System.currentTimeMillis();
        long stopAt = TrackingStopTime.NONE;
        if (configJson != null && !configJson.trim().isEmpty()) {
            try {
                JSONObject obj = new JSONObject(configJson);
                String supabaseUrl = obj.optString("supabaseUrl", "").trim();
                String anonKey = obj.optString("anonKey", "").trim();
                String orgId = obj.optString("orgId", "").trim();
                String userName = obj.optString("userName", "").trim();
                String trackingToken = obj.optString("trackingToken", "").trim();
                long tokenExpiresAt = obj.optLong("tokenExpiresAt", 0L);
                stopAt = TrackingStopTime.normalize(obj.optDouble("stopAt", 0.0));

                if (!supabaseUrl.isEmpty() && !isAllowedSupabaseUrl(supabaseUrl)) {
                    return false;
                }
                editor.putString(KEY_SUPABASE_URL, ALLOWED_SUPABASE_URL);
                if (!anonKey.isEmpty()) editor.putString(KEY_ANON_KEY, anonKey);
                if (!orgId.isEmpty()) editor.putString(KEY_ORG_ID, orgId);
                if (!obj.has("userName")) userName = prefs.getString(KEY_USER_NAME, "");
                switchUserLocked(prefs, editor, userName, trackingToken, tokenExpiresAt);
            } catch (Exception e) {
                return false;
            }
        }
        if (!prefs.contains(KEY_LEGACY_QUEUE_USER)) {
            editor.putString(KEY_LEGACY_QUEUE_USER, prefs.getString(KEY_USER_NAME, ""));
        }
        editor.putBoolean(KEY_RUNNING, true);
        editor.putLong(KEY_STARTED_AT, now);
        editor.putLong(KEY_STOP_AT, stopAt);
        editor.putString(KEY_MODE, "moving");
        editor.putInt(KEY_STATIONARY_STREAK, 0);
        editor.putBoolean(KEY_HAS_LAST_POS, false);
        editor.apply();
        return true;
    }

    /** 記録者を切り替える。前の作業者の未送信分が残っていれば、そのトークンを本人の送信用に取っておく。 */
    private void switchUserLocked(
        SharedPreferences prefs,
        SharedPreferences.Editor editor,
        String userName,
        String token,
        long expiresAt
    ) throws JSONException {
        JSONObject tokens = loadFormerTokens(prefs);
        String previousUser = prefs.getString(KEY_USER_NAME, "");
        String previousToken = prefs.getString(KEY_TRACKING_TOKEN, "");
        if (!previousToken.isEmpty()) {
            tokens.put(previousUser, new JSONObject()
                .put("token", previousToken)
                .put("expiresAt", prefs.getLong(KEY_TOKEN_EXPIRES_AT, 0L)));
        }
        JSONObject saved = (JSONObject) tokens.remove(userName);
        // 圏外などで新しいトークンを取得できなかった場合は、本人の有効なトークンを使い続ける
        if (token.isEmpty() && saved != null && saved.optLong("expiresAt", 0L) > System.currentTimeMillis()) {
            token = saved.optString("token", "");
            expiresAt = saved.optLong("expiresAt", 0L);
        }
        retainTokensOf(tokens, queuedUsers(loadQueueLocked(this)));
        editor.putString(KEY_USER_NAME, userName);
        editor.putString(KEY_TRACKING_TOKEN, token);
        editor.putLong(KEY_TOKEN_EXPIRES_AT, expiresAt);
        editor.putString(KEY_FORMER_TOKENS, tokens.toString());
    }

    private void markStopped() {
        getSharedPreferences(PREFS_NAME, MODE_PRIVATE)
            .edit()
            .putBoolean(KEY_RUNNING, false)
            .putLong(KEY_STOP_AT, TrackingStopTime.NONE)
            .apply();
    }

    private static boolean isExpiredRunDuration(Context context) {
        long startedAt = context.getSharedPreferences(PREFS_NAME, MODE_PRIVATE).getLong(KEY_STARTED_AT, 0L);
        return startedAt > 0L && (System.currentTimeMillis() - startedAt) > MAX_RUN_DURATION_MS;
    }

    private static boolean isStopAtReached(Context context) {
        return TrackingStopTime.isReached(getStopAt(context), System.currentTimeMillis());
    }

    /** 記録中でない、または停止時刻・最長記録時間を過ぎていれば、未送信分を送って終了する。 */
    private boolean endIfNotRecording() {
        if (stopFlushPending) return true;
        if (isRunning(this)) return false;
        handleStop(true);
        return true;
    }

    private void onStopAtTimer() {
        if (!isMarkedRunning(this)) return;
        if (!endIfNotRecording()) {
            armStopAtTimer();
        }
    }

    /** 端末が起きている間は時刻ちょうどに止める。スリープ中は次回アラームの上限（scheduleNextAlarm）で止める。 */
    private void armStopAtTimer() {
        mainHandler.removeCallbacks(stopAtRunnable);
        long stopAt = getStopAt(this);
        if (stopAt > TrackingStopTime.NONE) {
            mainHandler.postDelayed(stopAtRunnable, Math.max(0L, stopAt - System.currentTimeMillis()));
        }
    }

    private void applyStopAtChange() {
        armStopAtTimer();
        if (sampling.get()) return; // finishSample() が新しい停止時刻で次回を予約する
        if (nextTickElapsedMs > 0L) {
            setTickAlarm();
        } else {
            performOneShotSample();
        }
    }

    private void handleStop(final boolean flushFirst) {
        stopping.set(true);
        mainHandler.removeCallbacks(stopAtRunnable);
        cancelScheduledAlarm();
        cancelActiveSample();
        markStopped();
        final int generation = ++stopGeneration;

        if (flushFirst && getQueueSize(this) > 0) {
            stopFlushPending = true;
            acquireWakeLock(STOP_FLUSH_WAKE_LOCK_TIMEOUT_MS);
            if (inForeground) {
                updateNotification();
            }
            networkExecutor.execute(() -> {
                try {
                    flushQueue();
                } catch (Exception ignored) {
                }
                mainHandler.post(() -> {
                    if (generation == stopGeneration) {
                        finishStop();
                    }
                });
            });
        } else {
            finishStop();
        }
    }

    private void finishStop() {
        stopFlushPending = false;
        releaseWakeLock();
        stopForegroundCompat();
        // 後続の起動要求が届いている場合は終了しない
        stopSelf(lastStartId);
    }

    private void stopForegroundCompat() {
        inForeground = false;
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                stopForeground(STOP_FOREGROUND_REMOVE);
            } else {
                stopForeground(true);
            }
        } catch (Exception ignored) {
        }
    }

    private void ensureNotificationChannel() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) return;
        NotificationChannel existing = nm.getNotificationChannel(CHANNEL_ID);
        if (existing != null) return;
        NotificationChannel channel = new NotificationChannel(
            CHANNEL_ID,
            "出勤中の位置情報記録",
            NotificationManager.IMPORTANCE_LOW
        );
        channel.setDescription("出勤から退勤までの間、省電力モードで作業場所を記録します。");
        channel.enableVibration(false);
        channel.setSound(null, null);
        channel.setShowBadge(false);
        nm.createNotificationChannel(channel);
    }

    private Notification buildNotification() {
        SharedPreferences prefs = getSharedPreferences(PREFS_NAME, MODE_PRIVATE);
        String title;
        String text;
        if (isRunning(this)) {
            String mode = prefs.getString(KEY_MODE, "moving");
            int streak = prefs.getInt(KEY_STATIONARY_STREAK, 0);
            boolean slowStay = "stay".equals(mode) && streak >= STAY_STREAK_TO_SLOW;
            long stopAt = getStopAt(this);
            boolean afterClockOut = stopAt > TrackingStopTime.NONE;
            title = afterClockOut ? "情熱MAP 退勤後のGPS記録中" : "情熱MAP 出勤中";
            String lead = afterClockOut
                ? TrackingStopTime.label(stopAt, System.currentTimeMillis(), TimeZone.getDefault())
                : "位置情報を記録中";
            text = lead + (slowStay ? "（滞在中：10分間隔）" : "（移動中：2分間隔）");
        } else {
            title = "情熱MAP";
            text = "位置情報の記録を終了しています";
        }

        Intent openIntent = new Intent(this, MainActivity.class);
        openIntent.addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        int piFlags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            piFlags |= PendingIntent.FLAG_IMMUTABLE;
        }
        PendingIntent contentIntent = PendingIntent.getActivity(this, REQ_OPEN_APP, openIntent, piFlags);

        return new NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(getApplicationInfo().icon)
            .setContentTitle(title)
            .setContentText(text)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .setCategory(NotificationCompat.CATEGORY_SERVICE)
            .setContentIntent(contentIntent)
            .build();
    }

    private boolean promoteToForeground() {
        try {
            Notification notif = buildNotification();
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                startForeground(
                    NOTIFICATION_ID,
                    notif,
                    ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION
                );
            } else {
                startForeground(NOTIFICATION_ID, notif);
            }
            inForeground = true;
            return true;
        } catch (SecurityException se) {
            return false;
        } catch (Exception e) {
            return false;
        }
    }

    private void updateNotification() {
        try {
            NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null) {
                nm.notify(NOTIFICATION_ID, buildNotification());
            }
        } catch (Exception ignored) {
        }
    }

    private void acquireWakeLock(long timeoutMs) {
        try {
            if (activeWakeLock != null && activeWakeLock.isHeld()) {
                return;
            }
            PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
            if (pm != null) {
                activeWakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "jounetsumap:bg_location");
                activeWakeLock.setReferenceCounted(false);
                activeWakeLock.acquire(timeoutMs);
            }
        } catch (Exception ignored) {
        }
    }

    private void releaseWakeLock() {
        try {
            if (activeWakeLock != null && activeWakeLock.isHeld()) {
                activeWakeLock.release();
            }
        } catch (Exception ignored) {
        }
        activeWakeLock = null;
    }

    private void performOneShotSample() {
        if (stopping.get() || endIfNotRecording()) return;
        armStopAtTimer();
        if (!hasFineLocationPermission(this)) {
            handleStop(false);
            return;
        }
        if (locationManager == null) {
            scheduleNextAlarm(MOVING_INTERVAL_MS);
            return;
        }
        if (!sampling.compareAndSet(false, true)) {
            return;
        }

        bestCandidateLocation = null;
        acquireWakeLock(WAKE_LOCK_TIMEOUT_MS);

        List<String> providers = new ArrayList<>();
        try {
            if (locationManager.isProviderEnabled(LocationManager.GPS_PROVIDER)) {
                providers.add(LocationManager.GPS_PROVIDER);
            }
        } catch (Exception ignored) {
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            try {
                if (locationManager.isProviderEnabled(LocationManager.FUSED_PROVIDER)) {
                    providers.add(LocationManager.FUSED_PROVIDER);
                }
            } catch (Exception ignored) {
            }
        }
        try {
            if (locationManager.isProviderEnabled(LocationManager.NETWORK_PROVIDER)) {
                providers.add(LocationManager.NETWORK_PROVIDER);
            }
        } catch (Exception ignored) {
        }

        if (providers.isEmpty()) {
            sampling.set(false);
            releaseWakeLock();
            scheduleNextAlarm(MOVING_INTERVAL_MS);
            return;
        }

        // 直近のキャッシュ位置があれば候補として参照（3分以内のみ）
        long nowMs = System.currentTimeMillis();
        for (String provider : providers) {
            try {
                Location last = locationManager.getLastKnownLocation(provider);
                if (last != null && (nowMs - last.getTime()) <= 180_000L && isAcceptableLocation(last)) {
                    considerCandidate(last);
                }
            } catch (SecurityException ignored) {
            } catch (Exception ignored) {
            }
        }

        final LocationListener listener = new LocationListener() {
            @Override
            public void onLocationChanged(@NonNull Location location) {
                if (!sampling.get()) return;
                if (!isAcceptableLocation(location)) return;
                considerCandidate(location);
                String prov = location.getProvider();
                boolean isPreciseProvider =
                    LocationManager.GPS_PROVIDER.equals(prov) ||
                    (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && LocationManager.FUSED_PROVIDER.equals(prov));
                if (isPreciseProvider && location.hasAccuracy() && location.getAccuracy() <= GOOD_ACCURACY_METERS) {
                    finishSample(bestCandidateLocation);
                }
            }

            @Override
            public void onStatusChanged(String provider, int status, Bundle extras) {}

            @Override
            public void onProviderEnabled(@NonNull String provider) {}

            @Override
            public void onProviderDisabled(@NonNull String provider) {}
        };

        int registered = 0;
        activeListeners.clear();
        activeListeners.add(listener);
        for (String provider : providers) {
            try {
                locationManager.requestLocationUpdates(
                    provider,
                    0L,
                    0f,
                    listener,
                    Looper.getMainLooper()
                );
                registered++;
            } catch (SecurityException ignored) {
            } catch (Exception ignored) {
            }
        }

        if (registered == 0) {
            activeListeners.clear();
            finishSample(bestCandidateLocation);
            return;
        }

        sampleTimeoutRunnable = () -> finishSample(bestCandidateLocation);
        mainHandler.postDelayed(sampleTimeoutRunnable, SAMPLE_TIMEOUT_MS);
    }

    private void considerCandidate(Location loc) {
        if (loc == null) return;
        if (bestCandidateLocation == null) {
            bestCandidateLocation = loc;
            return;
        }
        float curAcc = bestCandidateLocation.hasAccuracy() ? bestCandidateLocation.getAccuracy() : 9999f;
        float newAcc = loc.hasAccuracy() ? loc.getAccuracy() : 9999f;
        if (newAcc < curAcc) {
            bestCandidateLocation = loc;
        } else if (Math.abs(newAcc - curAcc) <= 10f && loc.getTime() > bestCandidateLocation.getTime()) {
            bestCandidateLocation = loc;
        }
    }

    private boolean isAcceptableLocation(Location loc) {
        if (loc == null) return false;
        double lat = loc.getLatitude();
        double lng = loc.getLongitude();
        if (Double.isNaN(lat) || Double.isNaN(lng)) return false;
        if (lat < 20.0 || lat > 46.0 || lng < 122.0 || lng > 154.0) return false;
        if (loc.hasAccuracy() && loc.getAccuracy() > MAX_ACCEPTABLE_ACCURACY_METERS) return false;
        return true;
    }

    private void cancelActiveSample() {
        if (sampleTimeoutRunnable != null) {
            mainHandler.removeCallbacks(sampleTimeoutRunnable);
            sampleTimeoutRunnable = null;
        }
        if (locationManager != null && !activeListeners.isEmpty()) {
            for (LocationListener listener : activeListeners) {
                try {
                    locationManager.removeUpdates(listener);
                } catch (Exception ignored) {
                }
            }
        }
        activeListeners.clear();
        sampling.set(false);
        bestCandidateLocation = null;
        releaseWakeLock();
    }

    private void finishSample(Location chosen) {
        if (!sampling.getAndSet(false)) {
            return;
        }
        if (sampleTimeoutRunnable != null) {
            mainHandler.removeCallbacks(sampleTimeoutRunnable);
            sampleTimeoutRunnable = null;
        }
        if (locationManager != null && !activeListeners.isEmpty()) {
            for (LocationListener listener : activeListeners) {
                try {
                    locationManager.removeUpdates(listener);
                } catch (Exception ignored) {
                }
            }
        }
        activeListeners.clear();
        bestCandidateLocation = null;
        releaseWakeLock();

        if (stopping.get() || endIfNotRecording()) {
            return;
        }

        SharedPreferences prefs = getSharedPreferences(PREFS_NAME, MODE_PRIVATE);
        long nowMs = System.currentTimeMillis();
        long nextIntervalMs = MOVING_INTERVAL_MS;

        long stopAt = getStopAt(this);
        if (chosen != null && isAcceptableLocation(chosen)
            && TrackingStopTime.isRecordable(stopAt, nowMs)
            && TrackingStopTime.isRecordable(stopAt, chosen.getTime())) {
            double lat = chosen.getLatitude();
            double lng = chosen.getLongitude();
            double accuracy = chosen.hasAccuracy() ? Math.round(chosen.getAccuracy() * 10.0) / 10.0 : -1.0;

            boolean hasLast = prefs.getBoolean(KEY_HAS_LAST_POS, false);
            double lastLat = Double.longBitsToDouble(prefs.getLong(KEY_LAST_LAT, 0L));
            double lastLng = Double.longBitsToDouble(prefs.getLong(KEY_LAST_LNG, 0L));
            int streak = prefs.getInt(KEY_STATIONARY_STREAK, 0);
            String mode = "moving";

            if (!hasLast) {
                mode = "moving";
                streak = 0;
                nextIntervalMs = MOVING_INTERVAL_MS;
            } else {
                double dist = haversineMeters(lastLat, lastLng, lat, lng);
                if (dist >= MOVE_THRESHOLD_METERS) {
                    mode = "moving";
                    streak = 0;
                    nextIntervalMs = MOVING_INTERVAL_MS;
                } else {
                    streak += 1;
                    mode = "stay";
                    nextIntervalMs = (streak >= STAY_STREAK_TO_SLOW) ? STAY_INTERVAL_MS : MOVING_INTERVAL_MS;
                }
            }

            prefs.edit()
                .putBoolean(KEY_HAS_LAST_POS, true)
                .putLong(KEY_LAST_LAT, Double.doubleToRawLongBits(lat))
                .putLong(KEY_LAST_LNG, Double.doubleToRawLongBits(lng))
                .putInt(KEY_STATIONARY_STREAK, streak)
                .putString(KEY_MODE, mode)
                .putLong(KEY_LAST_SAMPLE_AT, nowMs)
                .apply();

            try {
                JSONObject point = new JSONObject();
                point.put("id", UUID.randomUUID().toString());
                point.put(POINT_USER_NAME, prefs.getString(KEY_USER_NAME, ""));
                point.put("lat", lat);
                point.put("lng", lng);
                point.put("recordedAt", nowMs);
                if (accuracy >= 0.0) {
                    point.put("accuracy", accuracy);
                }
                point.put("mode", mode);
                point.put("source", "android_bg");
                appendToQueue(this, point);
            } catch (Exception ignored) {
            }

            updateNotification();

            long lastFlushAt = prefs.getLong(KEY_LAST_FLUSH_AT, 0L);
            // 前の作業者の送れない分が残っていても、送信の頻度を上げない
            int queueSize = getQueueSize(this, prefs.getString(KEY_USER_NAME, ""));
            if ((nowMs - lastFlushAt) >= FLUSH_INTERVAL_MS || queueSize >= FLUSH_BATCH_THRESHOLD) {
                flushQueueAsync();
            }
        } else {
            String curMode = prefs.getString(KEY_MODE, "moving");
            int streak = prefs.getInt(KEY_STATIONARY_STREAK, 0);
            nextIntervalMs = ("stay".equals(curMode) && streak >= STAY_STREAK_TO_SLOW)
                ? STAY_INTERVAL_MS
                : MOVING_INTERVAL_MS;
        }

        scheduleNextAlarm(nextIntervalMs);
    }

    private PendingIntent getTickPendingIntent() {
        Intent intent = new Intent(this, BackgroundLocationService.class);
        intent.setAction(ACTION_SAMPLE_TICK);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            flags |= PendingIntent.FLAG_IMMUTABLE;
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            return PendingIntent.getForegroundService(this, REQ_TICK_ALARM, intent, flags);
        }
        return PendingIntent.getService(this, REQ_TICK_ALARM, intent, flags);
    }

    private void scheduleNextAlarm(long delayMs) {
        if (stopping.get() || !isMarkedRunning(this)) return;
        nextTickElapsedMs = SystemClock.elapsedRealtime() + Math.max(30_000L, delayMs);
        setTickAlarm();
    }

    /** 次回の記録予定を予約する。停止時刻の方が早ければ、その時刻に起動して終了処理を行う。 */
    private void setTickAlarm() {
        AlarmManager am = (AlarmManager) getSystemService(Context.ALARM_SERVICE);
        if (am == null) return;
        long nowElapsed = SystemClock.elapsedRealtime();
        long triggerAt = nowElapsed + TrackingStopTime.capDelay(
            Math.max(0L, nextTickElapsedMs - nowElapsed),
            getStopAt(this),
            System.currentTimeMillis()
        );
        PendingIntent pi = getTickPendingIntent();
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                am.setAndAllowWhileIdle(AlarmManager.ELAPSED_REALTIME_WAKEUP, triggerAt, pi);
            } else {
                am.set(AlarmManager.ELAPSED_REALTIME_WAKEUP, triggerAt, pi);
            }
        } catch (Exception ignored) {
        }
    }

    private void cancelScheduledAlarm() {
        nextTickElapsedMs = 0L;
        AlarmManager am = (AlarmManager) getSystemService(Context.ALARM_SERVICE);
        if (am == null) return;
        try {
            am.cancel(getTickPendingIntent());
        } catch (Exception ignored) {
        }
    }

    private void flushQueueAsync() {
        networkExecutor.execute(() -> {
            try {
                flushQueue();
            } catch (Exception ignored) {
            }
        });
    }

    private enum SendResult { SENT, NOT_SENT, OFFLINE }

    private static final class Sender {
        final String userName;
        final String token;
        final boolean current;

        Sender(String userName, String token, boolean current) {
            this.userName = userName;
            this.token = token;
            this.current = current;
        }
    }

    /**
     * 作業者ごとに、本人のトークンだけで未送信分を送る。現在の作業者を先に送り、
     * 有効なトークンがない人や送信に失敗した分はキューに残す（画面側が drainQueueJson で送る）。
     */
    private void flushQueue() {
        if (!flushing.compareAndSet(false, true)) {
            return;
        }
        try {
            for (Sender sender : listSenders()) {
                SendResult result;
                do {
                    if (Thread.currentThread().isInterrupted()) return;
                    result = sendBatch(sender);
                } while (result == SendResult.SENT);
                if (result == SendResult.OFFLINE) return;
            }
        } finally {
            flushing.set(false);
        }
    }

    private List<Sender> listSenders() {
        List<Sender> senders = new ArrayList<>();
        synchronized (QUEUE_LOCK) {
            SharedPreferences prefs = getSharedPreferences(PREFS_NAME, MODE_PRIVATE);
            Set<String> queued = queuedUsers(loadQueueLocked(this));
            String currentUser = prefs.getString(KEY_USER_NAME, "");
            String currentToken = prefs.getString(KEY_TRACKING_TOKEN, "");
            if (queued.contains(currentUser)
                && isUsableToken(currentToken, prefs.getLong(KEY_TOKEN_EXPIRES_AT, 0L), currentUser)) {
                senders.add(new Sender(currentUser, currentToken, true));
            }
            JSONObject tokens = loadFormerTokens(prefs);
            for (Iterator<String> it = tokens.keys(); it.hasNext(); ) {
                String userName = it.next();
                JSONObject saved = tokens.optJSONObject(userName);
                if (saved == null || !queued.contains(userName)) continue;
                String token = saved.optString("token", "");
                if (isUsableToken(token, saved.optLong("expiresAt", 0L), userName)) {
                    senders.add(new Sender(userName, token, false));
                }
            }
        }
        return senders;
    }

    private SendResult sendBatch(Sender sender) {
        try {
            SharedPreferences prefs = getSharedPreferences(PREFS_NAME, MODE_PRIVATE);
            String supabaseUrl = prefs.getString(KEY_SUPABASE_URL, "").replaceAll("/+$", "");
            String anonKey = prefs.getString(KEY_ANON_KEY, "");
            if (supabaseUrl.isEmpty() || anonKey.isEmpty() || !isAllowedSupabaseUrl(supabaseUrl)) {
                return SendResult.NOT_SENT;
            }

            JSONArray batch = peekUserPoints(this, sender.userName, MAX_FLUSH_BATCH);
            if (batch.length() == 0) {
                return SendResult.NOT_SENT;
            }

            JSONObject payload = new JSONObject();
            payload.put("action", "ingestBatch");
            payload.put("token", sender.token);
            payload.put("points", batch);

            byte[] bodyBytes = payload.toString().getBytes(StandardCharsets.UTF_8);
            URL url = new URL(supabaseUrl + "/functions/v1/tracking-ingest");
            HttpURLConnection conn = (HttpURLConnection) url.openConnection();
            try {
                conn.setRequestMethod("POST");
                conn.setConnectTimeout(15_000);
                conn.setReadTimeout(20_000);
                conn.setDoOutput(true);
                conn.setRequestProperty("Content-Type", "application/json; charset=UTF-8");
                conn.setRequestProperty("apikey", anonKey);

                try (OutputStream os = conn.getOutputStream()) {
                    os.write(bodyBytes);
                    os.flush();
                }

                int code = conn.getResponseCode();
                InputStream is = (code >= 200 && code < 300) ? conn.getInputStream() : conn.getErrorStream();
                String responseText = readAll(is);
                if (responseText.isEmpty()) return SendResult.NOT_SENT;
                JSONObject res = new JSONObject(responseText);
                if (code != 200 || !res.optBoolean("ok", false)) {
                    if (code == 401 && !sender.current && "token_expired".equals(res.optString("error"))) {
                        forgetFormerToken(sender);
                    }
                    return SendResult.NOT_SENT;
                }

                JSONArray ids = new JSONArray();
                for (int i = 0; i < batch.length(); i++) {
                    String id = batch.getJSONObject(i).optString("id", "");
                    if (!id.isEmpty()) ids.put(id);
                }
                int before = getQueueSize(this, sender.userName);
                removeQueueIds(this, ids.toString());
                if (sender.current) {
                    prefs.edit().putLong(KEY_LAST_FLUSH_AT, System.currentTimeMillis()).apply();
                }
                // キューを保存できず減らなかった場合に、同じ分を送り続けない
                return getQueueSize(this, sender.userName) < before ? SendResult.SENT : SendResult.NOT_SENT;
            } finally {
                conn.disconnect();
            }
        } catch (IOException e) {
            // 圏外・タイムアウト時はキューを保持し、次回またはアプリ復帰時に再送する
            return SendResult.OFFLINE;
        } catch (Exception e) {
            return SendResult.NOT_SENT;
        }
    }

    /** サーバーに拒否された前の作業者のトークンを消す。未送信分は画面側が送るまで残す。 */
    private void forgetFormerToken(Sender sender) {
        synchronized (QUEUE_LOCK) {
            SharedPreferences prefs = getSharedPreferences(PREFS_NAME, MODE_PRIVATE);
            JSONObject tokens = loadFormerTokens(prefs);
            JSONObject saved = tokens.optJSONObject(sender.userName);
            if (saved == null || !sender.token.equals(saved.optString("token", ""))) return;
            tokens.remove(sender.userName);
            prefs.edit().putString(KEY_FORMER_TOKENS, tokens.toString()).apply();
        }
    }

    /** 記録中の作業者のトークンを更新する。別の人に発行されたトークンなら無視する。 */
    static void saveCurrentUserToken(Context context, @Nullable String token, long expiresAt) {
        String value = token != null ? token : "";
        synchronized (QUEUE_LOCK) {
            SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, MODE_PRIVATE);
            if (!isTokenOf(value, prefs.getString(KEY_USER_NAME, ""))) return;
            prefs.edit()
                .putString(KEY_TRACKING_TOKEN, value)
                .putLong(KEY_TOKEN_EXPIRES_AT, expiresAt)
                .apply();
        }
    }

    private static boolean isUsableToken(String token, long expiresAt, String userName) {
        return !token.isEmpty() && expiresAt > System.currentTimeMillis() && isTokenOf(token, userName);
    }

    /** トークン（payload.署名）に書かれた作業者名を確かめる。サーバーはこの名前で位置を保存する。 */
    private static boolean isTokenOf(String token, String userName) {
        int dot = token.indexOf('.');
        if (dot <= 0) return true;
        try {
            byte[] payload = Base64.decode(token.substring(0, dot), Base64.URL_SAFE);
            String owner = new JSONObject(new String(payload, StandardCharsets.UTF_8)).optString("userName", "").trim();
            return owner.isEmpty() || owner.equals(userName);
        } catch (Exception e) {
            return true;
        }
    }

    private static JSONObject loadFormerTokens(SharedPreferences prefs) {
        try {
            return new JSONObject(prefs.getString(KEY_FORMER_TOKENS, "{}"));
        } catch (JSONException e) {
            return new JSONObject();
        }
    }

    private static boolean retainTokensOf(JSONObject tokens, Set<String> userNames) {
        boolean changed = false;
        for (Iterator<String> it = tokens.keys(); it.hasNext(); ) {
            if (!userNames.contains(it.next())) {
                it.remove();
                changed = true;
            }
        }
        return changed;
    }

    private static String readAll(@Nullable InputStream is) {
        if (is == null) return "";
        try (BufferedReader br = new BufferedReader(new InputStreamReader(is, StandardCharsets.UTF_8))) {
            StringBuilder sb = new StringBuilder();
            String line;
            while ((line = br.readLine()) != null) {
                sb.append(line);
            }
            return sb.toString();
        } catch (Exception e) {
            return "";
        }
    }

    private static double haversineMeters(double lat1, double lng1, double lat2, double lng2) {
        double r = 6378137.0;
        double dLat = Math.toRadians(lat2 - lat1);
        double dLng = Math.toRadians(lng2 - lng1);
        double a = Math.sin(dLat / 2.0) * Math.sin(dLat / 2.0)
            + Math.cos(Math.toRadians(lat1)) * Math.cos(Math.toRadians(lat2))
            * Math.sin(dLng / 2.0) * Math.sin(dLng / 2.0);
        double c = 2.0 * Math.atan2(Math.sqrt(a), Math.sqrt(1.0 - a));
        return r * c;
    }

    public static boolean isAllowedSupabaseUrl(String rawUrl) {
        if (rawUrl == null) return false;
        String normalized = rawUrl.trim().replaceAll("/+$", "");
        return ALLOWED_SUPABASE_URL.equalsIgnoreCase(normalized);
    }

    /** 記録中かどうか。停止時刻または最長記録時間を過ぎていれば、終了処理の前でも false。 */
    public static boolean isRunning(Context context) {
        return isMarkedRunning(context) && !isExpiredRunDuration(context) && !isStopAtReached(context);
    }

    /** 開始されたまま、まだ終了処理が済んでいないかどうか。 */
    static boolean isMarkedRunning(Context context) {
        return context != null
            && context.getSharedPreferences(PREFS_NAME, MODE_PRIVATE).getBoolean(KEY_RUNNING, false);
    }

    static long getStopAt(Context context) {
        return context.getSharedPreferences(PREFS_NAME, MODE_PRIVATE).getLong(KEY_STOP_AT, TrackingStopTime.NONE);
    }

    static void saveStopAt(Context context, long stopAt) {
        context.getSharedPreferences(PREFS_NAME, MODE_PRIVATE).edit().putLong(KEY_STOP_AT, stopAt).apply();
    }

    public static boolean hasFineLocationPermission(Context context) {
        return context != null && ContextCompat.checkSelfPermission(
            context,
            Manifest.permission.ACCESS_FINE_LOCATION
        ) == PackageManager.PERMISSION_GRANTED;
    }

    private static JSONArray loadQueueLocked(Context context) {
        File file = new File(context.getFilesDir(), QUEUE_FILE_NAME);
        if (!file.exists()) return new JSONArray();
        try (FileInputStream fis = new FileInputStream(file)) {
            String text = readAll(fis);
            if (text == null || text.trim().isEmpty()) return new JSONArray();
            JSONArray array = new JSONArray(text);
            labelLegacyPoints(context, array);
            return array;
        } catch (Exception e) {
            return new JSONArray();
        }
    }

    private static void labelLegacyPoints(Context context, JSONArray array) throws JSONException {
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, MODE_PRIVATE);
        String legacyUser = prefs.getString(KEY_LEGACY_QUEUE_USER, prefs.getString(KEY_USER_NAME, ""));
        for (int i = 0; i < array.length(); i++) {
            JSONObject item = array.optJSONObject(i);
            if (item != null && !item.has(POINT_USER_NAME)) {
                item.put(POINT_USER_NAME, legacyUser);
            }
        }
    }

    private static Set<String> queuedUsers(JSONArray array) {
        Set<String> users = new HashSet<>();
        for (int i = 0; i < array.length(); i++) {
            JSONObject item = array.optJSONObject(i);
            if (item != null) users.add(item.optString(POINT_USER_NAME, ""));
        }
        return users;
    }

    private static boolean isPointOf(@Nullable JSONObject item, String userName) {
        return item != null && userName.equals(item.optString(POINT_USER_NAME, ""));
    }

    private static void saveQueueLocked(Context context, JSONArray array) {
        File dir = context.getFilesDir();
        File tmpFile = new File(dir, QUEUE_TMP_FILE_NAME);
        File targetFile = new File(dir, QUEUE_FILE_NAME);
        try (FileOutputStream fos = new FileOutputStream(tmpFile, false)) {
            fos.write(array.toString().getBytes(StandardCharsets.UTF_8));
            fos.getFD().sync();
        } catch (Exception e) {
            return;
        }
        if (!tmpFile.renameTo(targetFile)) {
            try (FileOutputStream fos = new FileOutputStream(targetFile, false)) {
                fos.write(array.toString().getBytes(StandardCharsets.UTF_8));
            } catch (Exception ignored) {
            }
            //noinspection ResultOfMethodCallIgnored
            tmpFile.delete();
        }

        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, MODE_PRIVATE);
        JSONObject tokens = loadFormerTokens(prefs);
        if (retainTokensOf(tokens, queuedUsers(array))) {
            prefs.edit().putString(KEY_FORMER_TOKENS, tokens.toString()).apply();
        }
    }

    /** 上限は作業者ごとに数え、ある人の記録で別の人の未送信分を押し出さない。 */
    static void appendToQueue(Context context, JSONObject point) {
        String userName = point.optString(POINT_USER_NAME, "");
        synchronized (QUEUE_LOCK) {
            JSONArray array = loadQueueLocked(context);
            array.put(point);
            int excess = countPointsOf(array, userName) - MAX_QUEUE_SIZE_PER_USER;
            for (int i = 0; i < array.length() && excess > 0; ) {
                if (isPointOf(array.optJSONObject(i), userName)) {
                    array.remove(i);
                    excess--;
                } else {
                    i++;
                }
            }
            saveQueueLocked(context, array);
        }
    }

    private static int countPointsOf(JSONArray array, String userName) {
        int count = 0;
        for (int i = 0; i < array.length(); i++) {
            if (isPointOf(array.optJSONObject(i), userName)) count++;
        }
        return count;
    }

    public static int getQueueSize(Context context) {
        if (context == null) return 0;
        synchronized (QUEUE_LOCK) {
            return loadQueueLocked(context).length();
        }
    }

    private static int getQueueSize(Context context, String userName) {
        synchronized (QUEUE_LOCK) {
            return countPointsOf(loadQueueLocked(context), userName);
        }
    }

    private static JSONArray peekUserPoints(Context context, String userName, int maxCount) {
        JSONArray out = new JSONArray();
        synchronized (QUEUE_LOCK) {
            JSONArray array = loadQueueLocked(context);
            for (int i = 0; i < array.length() && out.length() < maxCount; i++) {
                JSONObject item = array.optJSONObject(i);
                if (isPointOf(item, userName)) out.put(item);
            }
        }
        return out;
    }

    /** 画面側へ渡す未送信分。送れない人の分が先頭を占めないよう、作業者ごとに1件ずつ順に取り出す。 */
    public static String peekQueueJson(Context context, int maxCount) {
        if (context == null) return "[]";
        int limit = Math.max(1, Math.min(maxCount > 0 ? maxCount : 200, 500));
        Map<String, List<JSONObject>> byUser = new LinkedHashMap<>();
        int total = 0;
        synchronized (QUEUE_LOCK) {
            JSONArray array = loadQueueLocked(context);
            for (int i = 0; i < array.length(); i++) {
                JSONObject item = array.optJSONObject(i);
                if (item == null) continue;
                byUser.computeIfAbsent(item.optString(POINT_USER_NAME, ""), k -> new ArrayList<>()).add(item);
                total++;
            }
        }
        JSONArray out = new JSONArray();
        int size = Math.min(limit, total);
        for (int round = 0; out.length() < size; round++) {
            for (List<JSONObject> points : byUser.values()) {
                if (round < points.size() && out.length() < size) out.put(points.get(round));
            }
        }
        return out.toString();
    }

    public static void removeQueueIds(Context context, String idsJson) {
        if (context == null || idsJson == null || idsJson.trim().isEmpty()) return;
        Set<String> idsToRemove = new HashSet<>();
        try {
            JSONArray ids = new JSONArray(idsJson);
            for (int i = 0; i < ids.length(); i++) {
                String id = ids.optString(i, "").trim();
                if (!id.isEmpty()) idsToRemove.add(id);
            }
        } catch (Exception e) {
            return;
        }
        if (idsToRemove.isEmpty()) return;

        synchronized (QUEUE_LOCK) {
            JSONArray array = loadQueueLocked(context);
            JSONArray kept = new JSONArray();
            boolean changed = false;
            for (int i = 0; i < array.length(); i++) {
                JSONObject item = array.optJSONObject(i);
                if (item == null) {
                    changed = true;
                    continue;
                }
                String id = item.optString("id", "").trim();
                if (!id.isEmpty() && idsToRemove.contains(id)) {
                    changed = true;
                    continue;
                }
                kept.put(item);
            }
            if (changed) {
                saveQueueLocked(context, kept);
            }
        }
    }
}

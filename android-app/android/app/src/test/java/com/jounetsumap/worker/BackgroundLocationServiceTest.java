package com.jounetsumap.worker;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;
import static org.robolectric.Shadows.shadowOf;

import android.Manifest;
import android.app.Activity;
import android.app.AlarmManager;
import android.app.Application;
import android.app.Notification;
import android.app.NotificationManager;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.location.Location;
import android.location.LocationManager;
import android.os.Looper;
import android.os.SystemClock;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLConnection;
import java.net.URLStreamHandler;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.time.Duration;
import java.time.ZonedDateTime;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.TimeZone;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;
import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.After;
import org.junit.Before;
import org.junit.BeforeClass;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.Robolectric;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.RuntimeEnvironment;
import org.robolectric.android.controller.ServiceController;
import org.robolectric.annotation.Config;

@RunWith(RobolectricTestRunner.class)
// instrumentedPackages: アプリ側の System.currentTimeMillis() もテスト用の時計に従わせる
@Config(sdk = 34, instrumentedPackages = "com.jounetsumap.worker")
public class BackgroundLocationServiceTest {

    private static final int NOTIFICATION_ID = 4101;
    private static final long NOW = at("2026-12-28T18:30:00");
    private static final long STOP_19 = at("2026-12-28T19:00:00");

    /** 送信先を差し替え、テストから本番サーバーへ接続しないようにする。 */
    private static volatile boolean online;
    private static volatile CountDownLatch serverGate;
    private static final AtomicInteger requests = new AtomicInteger();
    private static final Set<String> rejectedTokens = Collections.synchronizedSet(new HashSet<>());
    private static final List<JSONObject> sentBodies = Collections.synchronizedList(new ArrayList<>());

    private Application app;
    private ServiceController<BackgroundLocationService> controller;
    private int startId;

    private static long at(String isoLocal) {
        return ZonedDateTime.parse(isoLocal + "+09:00[Asia/Tokyo]").toInstant().toEpochMilli();
    }

    @BeforeClass
    public static void interceptHttps() {
        URL.setURLStreamHandlerFactory(protocol -> !"https".equals(protocol) ? null : new URLStreamHandler() {
            @Override
            protected URLConnection openConnection(URL url) {
                return new FakeConnection(url);
            }
        });
    }

    @Before
    public void setUp() {
        TimeZone.setDefault(TimeZone.getTimeZone("Asia/Tokyo"));
        online = false;
        serverGate = null;
        sentBodies.clear();
        rejectedTokens.clear();
        requests.set(0);
        startId = 0;
        app = RuntimeEnvironment.getApplication();
        shadowOf(app).grantPermissions(Manifest.permission.ACCESS_FINE_LOCATION);
        SystemClock.setCurrentTimeMillis(NOW);
        LocationManager lm = (LocationManager) app.getSystemService(Context.LOCATION_SERVICE);
        shadowOf(lm).setProviderEnabled(LocationManager.GPS_PROVIDER, true);
        shadowOf(lm).setProviderEnabled(LocationManager.NETWORK_PROVIDER, false);
        controller = Robolectric.buildService(BackgroundLocationService.class).create();
    }

    @After
    public void tearDown() {
        controller.destroy();
    }

    @Test
    public void startWithStopAt_persistsShowsTimeAndCapsAlarm() throws Exception {
        long stopAt = NOW + 60_000L;
        start(stopAt);
        fix(clockMs());

        assertEquals(stopAt, prefs().getLong("stopAt", -1L));
        assertEquals("18:31まで記録（移動中：2分間隔）", notificationText());
        assertEquals("情熱MAP 退勤後のGPS記録中", notificationTitle());
        assertEquals(1, queueSize());
        assertEquals(stopAt, nextAlarmAt());
    }

    @Test
    public void startWithoutStopAt_clearsStaleOne() throws Exception {
        prefs().edit().putLong("stopAt", NOW - 1000L).commit();
        start(0L);

        assertEquals(0L, prefs().getLong("stopAt", -1L));
        assertTrue(BackgroundLocationService.isRunning(app));
        assertFalse(stoppedSelf());
        assertEquals("位置情報を記録中（移動中：2分間隔）", notificationText());
        assertEquals("情熱MAP 出勤中", notificationTitle());
    }

    @Test
    public void reachingStopTime_offline_stopsAndKeepsQueue() throws Exception {
        start(STOP_19);
        fix(clockMs());
        assertEquals(1, queueSize());

        advanceTo(STOP_19);
        settleUntilStopped();

        assertStopped();
        assertEquals("1 point recorded before the stop time must survive a failed flush", 1, queueSize());
    }

    @Test
    public void reachingStopTime_online_flushesWholeQueue() throws Exception {
        online = true;
        seedQueue(450);
        start(STOP_19);

        advanceTo(STOP_19);
        settleUntilStopped();

        assertStopped();
        assertEquals(0, queueSize());
        assertEquals(3, sentBodies.size());
    }

    @Test
    public void positionAfterStopTime_isNeverStored() throws Exception {
        long stopAt = NOW + 5_000L;
        start(stopAt);
        fix(stopAt + 1L); // 端末時計より進んだ測位時刻
        assertEquals(0, queueSize());

        controller.get().onStartCommand(tick(), 0, ++startId);
        SystemClock.setCurrentTimeMillis(stopAt + 3_000L); // スリープ等でタイマーより先に測位が届いた場合
        fix(stopAt + 3_000L);
        settleUntilStopped();

        assertEquals(0, queueSize());
        assertStopped();
    }

    @Test
    public void tickAfterStopTime_callsStartForegroundBeforeStopping() throws Exception {
        markRunning(NOW - 60_000L);
        seedQueue(1);
        controller.get().onStartCommand(tick(), 0, ++startId);

        assertEquals(NOTIFICATION_ID, shadowOf(controller.get()).getLastForegroundNotificationId());
        assertEquals("位置情報の記録を終了しています", notificationText());
        assertEquals("情熱MAP", notificationTitle());
        settleUntilStopped();
        assertStopped();
        assertEquals(1, queueSize());
    }

    @Test
    public void startAfterStopTime_callsStartForegroundBeforeStopping() throws Exception {
        start(NOW - 1L);

        assertEquals(NOTIFICATION_ID, shadowOf(controller.get()).getLastForegroundNotificationId());
        settleUntilStopped();
        assertStopped();
        assertEquals(0, queueSize());
    }

    @Test
    public void lateIntentsAfterStop_callStartForegroundAndStop() {
        for (String action : new String[] {
            BackgroundLocationService.ACTION_SAMPLE_TICK,
            BackgroundLocationService.ACTION_UPDATE_TOKEN,
            BackgroundLocationService.ACTION_FLUSH_NOW
        }) {
            ServiceController<BackgroundLocationService> c =
                Robolectric.buildService(BackgroundLocationService.class).create();
            c.get().onStartCommand(new Intent(action), 0, 1);
            assertEquals(action, NOTIFICATION_ID, shadowOf(c.get()).getLastForegroundNotificationId());
            assertTrue(action, shadowOf(c.get()).isStoppedBySelf());
            c.destroy();
        }
    }

    @Test
    public void processRestartBeforeStopTime_resumesWithStopTime() throws Exception {
        markRunning(NOW + 60_000L);
        controller.get().onStartCommand(null, 0, ++startId);
        assertEquals("18:31まで記録（移動中：2分間隔）", notificationText());
        assertEquals("情熱MAP 退勤後のGPS記録中", notificationTitle());

        advanceTo(NOW + 60_000L);
        settleUntilStopped();
        assertStopped();
    }

    @Test
    public void clearingStopTime_cancelsStopAndRestoresNotificationAndAlarm() throws Exception {
        start(NOW + 60_000L);
        fix(clockMs());
        long capped = nextAlarmAt();

        setStopAt(0L);
        assertEquals("位置情報を記録中（移動中：2分間隔）", notificationText());
        assertEquals("情熱MAP 出勤中", notificationTitle());
        assertEquals(NOW + 120_000L, nextAlarmAt());
        assertTrue(capped < nextAlarmAt());

        advanceTo(NOW + 90_000L);
        assertTrue(BackgroundLocationService.isRunning(app));
        assertFalse(stoppedSelf());
    }

    @Test
    public void extendingStopTime_cancelsEarlierStop() throws Exception {
        start(NOW + 60_000L);
        fix(clockMs());
        setStopAt(STOP_19);
        assertEquals("19:00まで記録（移動中：2分間隔）", notificationText());
        assertEquals("情熱MAP 退勤後のGPS記録中", notificationTitle());

        advanceTo(NOW + 90_000L);
        assertTrue(BackgroundLocationService.isRunning(app));
        assertFalse(stoppedSelf());

        advanceTo(STOP_19);
        settleUntilStopped();
        assertStopped();
    }

    @Test
    public void settingStopTimeDuringShift_switchesNotificationToAfterClockOut() throws Exception {
        start(0L);
        assertEquals("情熱MAP 出勤中", notificationTitle());

        setStopAt(STOP_19);
        assertEquals("情熱MAP 退勤後のGPS記録中", notificationTitle());
        assertEquals("19:00まで記録（移動中：2分間隔）", notificationText());
    }

    @Test
    public void bringingStopTimeForward_stopsAtTheNewTime() throws Exception {
        start(STOP_19);
        fix(clockMs());
        setStopAt(NOW + 60_000L);
        assertEquals(NOW + 60_000L, nextAlarmAt());

        advanceTo(NOW + 60_000L);
        settleUntilStopped();
        assertStopped();
    }

    @Test
    public void settingPastStopTime_stopsRunningServiceAtOnce() throws Exception {
        start(0L);
        setStopAt(NOW - 1L);
        settleUntilStopped();
        assertStopped();
    }

    @Test
    public void setStopAtRightAfterStart_isNotOverwrittenByStartConfig() throws Exception {
        BackgroundLocationService.saveStopAt(app, STOP_19); // bridge saves before the queued intents arrive
        start(0L);
        setStopAt(STOP_19);
        assertEquals(STOP_19, prefs().getLong("stopAt", -1L));
    }

    @Test
    public void setStopAtWhileNotRunning_doesNotStartRecording() {
        setStopAt(STOP_19);
        assertTrue(stoppedSelf());
        assertFalse(BackgroundLocationService.isRunning(app));
        assertNull(shadowOf(alarmManager()).peekNextScheduledAlarm());
    }

    @Test
    public void newShiftDuringStopFlush_isNotEndedByOldStop() throws Exception {
        online = true;
        serverGate = new CountDownLatch(1);
        seedQueue(1);
        start(NOW + 10_000L);
        advanceTo(NOW + 10_000L);
        assertFalse(BackgroundLocationService.isRunning(app));
        assertFalse("must wait for the flush", stoppedSelf());

        start(0L);
        serverGate.countDown();
        waitForQueue(0);
        settle();

        assertTrue(BackgroundLocationService.isRunning(app));
        assertFalse(stoppedSelf());
    }

    @Test
    public void bootReceiver_startsServiceEvenAfterStopTime() {
        LocationBootReceiver receiver = new LocationBootReceiver();
        Intent boot = new Intent(Intent.ACTION_BOOT_COMPLETED);

        receiver.onReceive(app, boot);
        assertNull(shadowOf(app).getNextStartedService());

        markRunning(NOW - 60_000L);
        receiver.onReceive(app, boot);
        Intent started = shadowOf(app).getNextStartedService();
        assertNotNull(started);
        assertEquals(BackgroundLocationService.ACTION_SAMPLE_TICK, started.getAction());
    }

    @Test
    public void bridge_setStopAt_requiresTrustedOriginAndReportsStatus() throws Exception {
        Activity activity = Robolectric.buildActivity(Activity.class).get();
        new NativeLocationBridge(activity, null, () -> false).setStopAt(STOP_19);
        assertEquals(0L, prefs().getLong("stopAt", 0L));
        assertNull(shadowOf(app).getNextStartedService());

        NativeLocationBridge bridge = new NativeLocationBridge(activity, null, () -> true);
        assertEquals(0L, new JSONObject(bridge.getStatus()).getLong("stopAt"));
        bridge.setStopAt((double) STOP_19);
        assertEquals(STOP_19, new JSONObject(bridge.getStatus()).getLong("stopAt"));
        Intent sent = shadowOf(app).getNextStartedService();
        assertEquals(BackgroundLocationService.ACTION_SET_STOP_AT, sent.getAction());
        assertEquals(STOP_19, sent.getLongExtra(BackgroundLocationService.EXTRA_STOP_AT, 0L));

        bridge.setStopAt(0);
        assertEquals(0L, new JSONObject(bridge.getStatus()).getLong("stopAt"));
    }

    @Test
    public void offlinePointsOfA_areSentWithTokenOfA_afterBStarts() throws Exception {
        startAs("A", "token-A", NOW + 3_600_000L);
        fix(clockMs());
        stop();
        settleUntilStopped();
        assertEquals(1, queueSize());

        startAs("B", "token-B", NOW + 3_600_000L);
        assertEquals("token-A", formerTokens().getJSONObject("A").getString("token"));
        online = true;
        fix(clockMs());
        waitForQueue(0);

        assertEquals("B|A", String.join("|", sentUsers())); // 現在の作業者が先
        assertSentOnlyWithOwnToken();
        assertEquals("token must go once the queue is empty", 0, formerTokens().length());
        assertFalse(prefs().getAll().toString().contains("token-A"));
    }

    @Test
    public void expiredTokenOfA_keepsPointsForWebAndDoesNotBlockB() throws Exception {
        seedQueue("A", 300);
        prefs().edit().putString("userName", "A").putString("trackingToken", "token-A")
            .putLong("tokenExpiresAt", NOW - 1L).commit();
        online = true;
        startAs("B", "token-B", NOW + 3_600_000L);
        fix(clockMs());
        waitForQueue(300);

        assertEquals("B", String.join("|", sentUsers()));
        assertSentOnlyWithOwnToken();
        JSONArray drained = new JSONArray(BackgroundLocationService.peekQueueJson(app, 200));
        assertEquals(200, drained.length());
        for (int i = 0; i < drained.length(); i++) {
            assertEquals("A", drained.getJSONObject(i).getString("userName"));
        }

        BackgroundLocationService.removeQueueIds(app, idsOf("A", 300));
        assertEquals(0, queueSize());
        assertEquals(0, formerTokens().length());
    }

    @Test
    public void rejectedTokenOfA_keepsPointsForWebAndDoesNotBlockB() throws Exception {
        seedQueue("A", 1);
        startAs("A", "token-A", NOW + 3_600_000L);
        startAs("B", "token-B", NOW + 3_600_000L);
        rejectedTokens.add("token-A");
        online = true;
        fix(clockMs());
        waitForQueue(1);
        waitUntilSent(2);

        assertSentOnlyWithOwnToken();
        assertEquals("[\"p-A-0\"]", queuedIds("A").toString());
        assertEquals(0, formerTokens().length());
    }

    @Test
    public void missingTokenOfB_doesNotBorrowTokenOfA() throws Exception {
        seedQueue("A", 1);
        startAs("A", "token-A", NOW + 3_600_000L);
        startAs("B", "", 0L);
        online = true;
        fix(clockMs());
        waitForQueue(1);

        assertEquals("A", String.join("|", sentUsers()));
        assertSentOnlyWithOwnToken();
        assertEquals(1, queuedIds("B").size());
    }

    @Test
    public void sameUserRestartingOffline_keepsOwnValidToken() throws Exception {
        startAs("A", "token-A", NOW + 3_600_000L);
        startAs("A", "", 0L);
        assertEquals("token-A", prefs().getString("trackingToken", ""));
        assertEquals(0, formerTokens().length());
    }

    @Test
    public void v111Queue_belongsToUserSavedBeforeFirstStart() throws Exception {
        seedQueue(null, 3);
        prefs().edit().putString("userName", "A").putString("trackingToken", "token-A")
            .putLong("tokenExpiresAt", NOW + 3_600_000L).commit();
        assertEquals(3, queuedIds("A").size()); // 開始前に画面側が取り出す場合

        startAs("B", "token-B", NOW + 3_600_000L);
        assertEquals(3, queuedIds("A").size());
        startAs("C", "token-C", NOW + 3_600_000L);
        assertEquals(3, queuedIds("A").size());

        online = true;
        fix(clockMs());
        waitForQueue(0);
        assertEquals("C|A", String.join("|", sentUsers()));
        assertSentOnlyWithOwnToken();
    }

    @Test
    public void moreThan200PointsFromTwoUsers_areBatchedPerUser() throws Exception {
        seedQueue("A", 450);
        startAs("A", "token-A", NOW + 3_600_000L);
        startAs("B", "token-B", NOW + 3_600_000L);
        for (int i = 0; i < 250; i++) {
            BackgroundLocationService.appendToQueue(app, point("B", i));
        }

        JSONArray drained = new JSONArray(BackgroundLocationService.peekQueueJson(app, 200));
        int ofB = 0;
        for (int i = 0; i < drained.length(); i++) {
            if ("B".equals(drained.getJSONObject(i).getString("userName"))) ofB++;
        }
        assertEquals("a long queue of A must not hide points of B", 100, ofB);

        online = true;
        stop();
        settleUntilStopped();
        assertEquals(0, queueSize());
        assertEquals("B|B|A|A|A", String.join("|", sentUsers()));
        assertSentOnlyWithOwnToken();
        assertEquals(700, sentIds().size());
    }

    @Test
    public void ackDuringFlush_neitherLosesNorResurrectsPoints() throws Exception {
        seedQueue("A", 3);
        startAs("A", "token-A", NOW + 3_600_000L);
        startAs("B", "token-B", NOW + 3_600_000L);
        online = true;
        serverGate = new CountDownLatch(1);
        BackgroundLocationService.appendToQueue(app, point("B", 0));
        controller.get().onStartCommand(new Intent(BackgroundLocationService.ACTION_FLUSH_NOW), 0, ++startId);
        waitUntilRequested(1); // B の送信中

        BackgroundLocationService.removeQueueIds(app, "[\"p-B-0\",\"p-A-0\"]");
        BackgroundLocationService.appendToQueue(app, point("B", 1));
        assertEquals("[\"p-B-1\"]", queuedIds("B").toString());
        serverGate.countDown();
        waitUntilSent(2);
        settle();

        waitForQueue(1);
        assertEquals("the point added during the flush must stay queued", "[\"p-B-1\"]", queuedIds("B").toString());
        assertFalse(sentIds().contains("p-A-0"));
        assertSentOnlyWithOwnToken();
        assertEquals(0, formerTokens().length());
    }

    @Test
    public void queueLimit_isCountedPerUser() throws Exception {
        int max = BackgroundLocationService.MAX_QUEUE_SIZE_PER_USER;
        seedQueue("A", max);
        for (int i = 0; i < 3; i++) {
            BackgroundLocationService.appendToQueue(app, point("B", i));
        }
        assertEquals(max + 3, queueSize());

        BackgroundLocationService.appendToQueue(app, point("A", max));
        assertEquals(max + 3, queueSize());
        String queue = new String(Files.readAllBytes(queueFile().toPath()), StandardCharsets.UTF_8);
        assertFalse(queue.contains("\"p-A-0\""));
        assertTrue(queue.contains("\"p-A-1\""));
        assertTrue(queue.contains("\"p-B-0\""));
    }

    @Test
    public void updateToken_ignoresTokenIssuedForAnotherUser() throws Exception {
        String tokenA = signedToken("山田");
        startAs("山田", tokenA, NOW + 3_600_000L);
        BackgroundLocationService.saveCurrentUserToken(app, signedToken("佐藤"), NOW + 7_200_000L);
        assertEquals(tokenA, prefs().getString("trackingToken", ""));
        assertEquals(NOW + 3_600_000L, prefs().getLong("tokenExpiresAt", 0L));

        BackgroundLocationService.saveCurrentUserToken(app, tokenA + "2", NOW + 7_200_000L);
        assertEquals(tokenA + "2", prefs().getString("trackingToken", ""));

        // v1.11 で別の人のトークンに置き換わっていた場合も使わない
        prefs().edit().putString("trackingToken", signedToken("佐藤")).commit();
        online = true;
        fix(clockMs());
        TimeUnit.MILLISECONDS.sleep(200);
        assertEquals(0, sentBodies.size());
        assertEquals(1, queueSize());
    }

    private void startAs(String userName, String token, long expiresAt) throws Exception {
        sendStart(new JSONObject()
            .put("supabaseUrl", BackgroundLocationService.ALLOWED_SUPABASE_URL)
            .put("anonKey", "test-anon")
            .put("userName", userName)
            .put("trackingToken", token)
            .put("tokenExpiresAt", expiresAt));
    }

    private void sendStart(JSONObject config) {
        Intent intent = new Intent(BackgroundLocationService.ACTION_START)
            .putExtra(BackgroundLocationService.EXTRA_CONFIG_JSON, config.toString());
        controller.get().onStartCommand(intent, 0, ++startId);
    }

    private void stop() {
        controller.get().onStartCommand(new Intent(BackgroundLocationService.ACTION_STOP), 0, ++startId);
    }

    private static String signedToken(String userName) throws Exception {
        String payload = new JSONObject().put("v", 1).put("userName", userName).toString();
        return java.util.Base64.getUrlEncoder().withoutPadding()
            .encodeToString(payload.getBytes(StandardCharsets.UTF_8)) + ".signature";
    }

    private JSONObject formerTokens() throws Exception {
        return new JSONObject(prefs().getString(BackgroundLocationService.KEY_FORMER_TOKENS, "{}"));
    }

    private List<String> queuedIds(String userName) throws Exception {
        JSONArray queue = new JSONArray(BackgroundLocationService.peekQueueJson(app, 500));
        List<String> ids = new ArrayList<>();
        for (int i = 0; i < queue.length(); i++) {
            JSONObject item = queue.getJSONObject(i);
            if (userName.equals(item.getString("userName"))) ids.add("\"" + item.getString("id") + "\"");
        }
        return ids;
    }

    private static String idsOf(String userName, int count) {
        JSONArray ids = new JSONArray();
        for (int i = 0; i < count; i++) ids.put("p-" + userName + "-" + i);
        return ids.toString();
    }

    private static List<String> sentUsers() throws Exception {
        List<String> users = new ArrayList<>();
        for (JSONObject body : new ArrayList<>(sentBodies)) {
            users.add(body.getJSONArray("points").getJSONObject(0).getString("userName"));
        }
        return users;
    }

    private static Set<String> sentIds() throws Exception {
        Set<String> ids = new HashSet<>();
        for (JSONObject body : new ArrayList<>(sentBodies)) {
            JSONArray points = body.getJSONArray("points");
            for (int i = 0; i < points.length(); i++) ids.add(points.getJSONObject(i).getString("id"));
        }
        return ids;
    }

    private static void assertSentOnlyWithOwnToken() throws Exception {
        for (JSONObject body : new ArrayList<>(sentBodies)) {
            JSONArray points = body.getJSONArray("points");
            assertTrue(points.length() <= 200);
            for (int i = 0; i < points.length(); i++) {
                assertEquals(body.getString("token"), "token-" + points.getJSONObject(i).getString("userName"));
            }
        }
    }

    private static void waitUntilSent(int count) throws Exception {
        for (int i = 0; i < 500 && sentBodies.size() < count; i++) TimeUnit.MILLISECONDS.sleep(10);
        assertEquals(count, sentBodies.size());
        TimeUnit.MILLISECONDS.sleep(100);
    }

    private static void waitUntilRequested(int count) throws Exception {
        for (int i = 0; i < 500 && requests.get() < count; i++) TimeUnit.MILLISECONDS.sleep(10);
        assertEquals(count, requests.get());
    }

    private void start(long stopAt) throws Exception {
        JSONObject config = new JSONObject()
            .put("supabaseUrl", BackgroundLocationService.ALLOWED_SUPABASE_URL)
            .put("anonKey", "test-anon")
            .put("userName", "テスト")
            .put("trackingToken", "test-token")
            .put("tokenExpiresAt", NOW + 18L * 3_600_000L);
        if (stopAt != 0L) config.put("stopAt", stopAt);
        sendStart(config);
    }

    private void setStopAt(long stopAt) {
        Intent intent = new Intent(BackgroundLocationService.ACTION_SET_STOP_AT)
            .putExtra(BackgroundLocationService.EXTRA_STOP_AT, stopAt);
        controller.get().onStartCommand(intent, 0, ++startId);
    }

    private static long clockMs() {
        return SystemClock.uptimeMillis();
    }

    private static Intent tick() {
        return new Intent(BackgroundLocationService.ACTION_SAMPLE_TICK);
    }

    private void markRunning(long stopAt) {
        prefs().edit()
            .putBoolean("running", true)
            .putLong("startedAt", NOW - 3_600_000L)
            .putLong("stopAt", stopAt)
            .commit();
    }

    private void fix(long timeMs) {
        Location location = new Location(LocationManager.GPS_PROVIDER);
        location.setLatitude(35.0);
        location.setLongitude(135.0);
        location.setAccuracy(5f);
        location.setTime(timeMs);
        location.setElapsedRealtimeNanos(SystemClock.elapsedRealtimeNanos());
        shadowOf((LocationManager) app.getSystemService(Context.LOCATION_SERVICE)).simulateLocation(location);
        settle();
    }

    private void seedQueue(int count) throws Exception {
        seedQueue("テスト", count);
    }

    /** userName が null なら v1.11 が保存した形式（作業者名なし）にする。 */
    private void seedQueue(String userName, int count) throws Exception {
        JSONArray queue = new JSONArray();
        for (int i = 0; i < count; i++) {
            queue.put(point(userName, i));
        }
        Files.write(queueFile().toPath(), queue.toString().getBytes(StandardCharsets.UTF_8));
    }

    private File queueFile() {
        return new File(app.getFilesDir(), "bg_tracking_queue.json");
    }

    private static JSONObject point(String userName, int index) throws Exception {
        return new JSONObject()
            .put("id", "p-" + userName + "-" + index)
            .put("recordedAt", NOW - 10_000L + index)
            .putOpt("userName", userName);
    }

    private void advanceTo(long epochMs) {
        shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(epochMs - clockMs()));
    }

    private static void settle() {
        shadowOf(Looper.getMainLooper()).idle();
    }

    private void settleUntilStopped() throws Exception {
        for (int i = 0; i < 500 && !stoppedSelf(); i++) {
            TimeUnit.MILLISECONDS.sleep(10);
            settle();
        }
    }

    private void waitForQueue(int size) throws Exception {
        for (int i = 0; i < 500 && queueSize() != size; i++) {
            TimeUnit.MILLISECONDS.sleep(10);
        }
        assertEquals(size, queueSize());
        TimeUnit.MILLISECONDS.sleep(100);
    }

    private void assertStopped() {
        assertTrue(stoppedSelf());
        assertTrue(shadowOf(controller.get()).isForegroundStopped());
        assertFalse(prefs().getBoolean("running", true));
        assertEquals(0L, prefs().getLong("stopAt", -1L));
        assertNull(shadowOf(alarmManager()).peekNextScheduledAlarm());
    }

    private boolean stoppedSelf() {
        return shadowOf(controller.get()).isStoppedBySelf();
    }

    private int queueSize() {
        return BackgroundLocationService.getQueueSize(app);
    }

    private long nextAlarmAt() {
        return shadowOf(alarmManager()).peekNextScheduledAlarm().getTriggerAtMs();
    }

    private AlarmManager alarmManager() {
        return (AlarmManager) app.getSystemService(Context.ALARM_SERVICE);
    }

    private SharedPreferences prefs() {
        return app.getSharedPreferences(BackgroundLocationService.PREFS_NAME, Context.MODE_PRIVATE);
    }

    private String notificationTitle() {
        return String.valueOf(currentNotification().extras.getCharSequence(Notification.EXTRA_TITLE));
    }

    private String notificationText() {
        return String.valueOf(currentNotification().extras.getCharSequence(Notification.EXTRA_TEXT));
    }

    private Notification currentNotification() {
        NotificationManager nm = (NotificationManager) app.getSystemService(Context.NOTIFICATION_SERVICE);
        Notification posted = shadowOf(nm).getNotification(NOTIFICATION_ID);
        return posted != null ? posted : shadowOf(controller.get()).getLastForegroundNotification();
    }

    private static final class FakeConnection extends HttpURLConnection {
        private final ByteArrayOutputStream body = new ByteArrayOutputStream();

        FakeConnection(URL url) {
            super(url);
        }

        @Override
        public OutputStream getOutputStream() throws IOException {
            if (!online) throw new IOException("offline");
            return body;
        }

        @Override
        public int getResponseCode() throws IOException {
            requests.incrementAndGet();
            try {
                if (serverGate != null) serverGate.await(10, TimeUnit.SECONDS);
                JSONObject sent = new JSONObject(body.toString("UTF-8"));
                sentBodies.add(sent);
                return rejectedTokens.contains(sent.getString("token")) ? 401 : 200;
            } catch (Exception e) {
                throw new IOException(e);
            }
        }

        @Override
        public InputStream getErrorStream() {
            return new ByteArrayInputStream(
                "{\"ok\":false,\"error\":\"token_expired\"}".getBytes(StandardCharsets.UTF_8)
            );
        }

        @Override
        public InputStream getInputStream() {
            return new ByteArrayInputStream("{\"ok\":true}".getBytes(StandardCharsets.UTF_8));
        }

        @Override
        public void connect() {}

        @Override
        public void disconnect() {}

        @Override
        public boolean usingProxy() {
            return false;
        }
    }
}

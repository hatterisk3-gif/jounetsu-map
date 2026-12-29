package com.jounetsumap.worker;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertTrue;

import android.app.Application;
import android.content.ComponentName;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Color;
import android.net.Uri;
import android.util.Base64;
import java.io.File;
import java.io.FileOutputStream;
import java.util.ArrayList;
import java.util.List;
import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.After;
import org.junit.Before;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.RuntimeEnvironment;
import org.robolectric.annotation.Config;

@RunWith(RobolectricTestRunner.class)
@Config(sdk = 34)
public class NativeShareBridgeTest {

    private Application app;
    private List<File> tempFiles;

    @Before
    public void setUp() {
        app = RuntimeEnvironment.getApplication();
        tempFiles = new ArrayList<>();
    }

    @After
    public void tearDown() {
        for (File f : tempFiles) {
            if (f != null && f.exists()) {
                //noinspection ResultOfMethodCallIgnored
                f.delete();
            }
        }
        File shareDir = new File(app.getCacheDir(), "pm_shared_incoming");
        if (shareDir.exists()) {
            File[] children = shareDir.listFiles();
            if (children != null) {
                for (File c : children) {
                    //noinspection ResultOfMethodCallIgnored
                    c.delete();
                }
            }
        }
    }

    private File createTempImage(String name, Bitmap.CompressFormat format, int color) throws Exception {
        File file = File.createTempFile(name, format == Bitmap.CompressFormat.PNG ? ".png" : ".jpg", app.getCacheDir());
        Bitmap bmp = Bitmap.createBitmap(40, 30, Bitmap.Config.ARGB_8888);
        bmp.eraseColor(color);
        try (FileOutputStream fos = new FileOutputStream(file)) {
            assertTrue(bmp.compress(format, 95, fos));
        }
        bmp.recycle();
        tempFiles.add(file);
        return file;
    }

    private ResolveInfo findByClassName(List<ResolveInfo> list, String fullName) {
        for (ResolveInfo info : list) {
            if (info.activityInfo != null && fullName.equals(info.activityInfo.name)) {
                return info;
            }
        }
        return null;
    }

    @Test
    public void manifestExposesShareAliasWithAddPhotoLabel() {
        PackageManager pm = app.getPackageManager();
        String pkg = app.getPackageName();

        CharSequence appLabel = pm.getApplicationLabel(app.getApplicationInfo());
        assertEquals("情熱MAP", String.valueOf(appLabel));

        Intent launcherIntent = new Intent(Intent.ACTION_MAIN);
        launcherIntent.addCategory(Intent.CATEGORY_LAUNCHER);
        launcherIntent.setPackage(pkg);
        List<ResolveInfo> launchers = pm.queryIntentActivities(launcherIntent, 0);
        ResolveInfo mainLauncher = findByClassName(launchers, pkg + ".MainActivity");
        assertNotNull("MainActivity should resolve for LAUNCHER", mainLauncher);
        assertEquals("情熱MAP", String.valueOf(mainLauncher.loadLabel(pm)));

        Intent sendSingle = new Intent(Intent.ACTION_SEND);
        sendSingle.setType("image/jpeg");
        sendSingle.setPackage(pkg);
        List<ResolveInfo> singleTargets = pm.queryIntentActivities(sendSingle, 0);
        ResolveInfo singleAlias = findByClassName(singleTargets, pkg + ".ShareAddPhotoActivity");
        assertNotNull("ShareAddPhotoActivity should resolve for ACTION_SEND image/jpeg", singleAlias);
        assertEquals("写真を追加", String.valueOf(singleAlias.loadLabel(pm)));
        assertEquals(pkg + ".MainActivity", singleAlias.activityInfo.targetActivity);

        Intent sendMultiple = new Intent(Intent.ACTION_SEND_MULTIPLE);
        sendMultiple.setType("image/*");
        sendMultiple.setPackage(pkg);
        List<ResolveInfo> multipleTargets = pm.queryIntentActivities(sendMultiple, 0);
        ResolveInfo multipleAlias = findByClassName(multipleTargets, pkg + ".ShareAddPhotoActivity");
        assertNotNull("ShareAddPhotoActivity should resolve for ACTION_SEND_MULTIPLE image/*", multipleAlias);
        assertEquals("写真を追加", String.valueOf(multipleAlias.loadLabel(pm)));
        assertEquals(
            new ComponentName(pkg, pkg + ".ShareAddPhotoActivity").getClassName(),
            multipleAlias.activityInfo.name
        );
    }

    @Test
    public void singleAndMultipleImageSharesRoundTripAndAckClearsCache() throws Exception {
        File pngFile = createTempImage("crop_single", Bitmap.CompressFormat.PNG, Color.GREEN);
        File jpgFile = createTempImage("crop_second", Bitmap.CompressFormat.JPEG, Color.RED);

        NativeShareBridge bridge = new NativeShareBridge(app, null, () -> true, Runnable::run);

        Intent single = new Intent(Intent.ACTION_SEND);
        single.setType("image/png");
        single.putExtra(Intent.EXTRA_STREAM, Uri.fromFile(pngFile));
        single.putExtra(Intent.EXTRA_SUBJECT, "圃場チェック");
        single.putExtra(Intent.EXTRA_TEXT, "トマトの葉を確認");

        assertTrue(bridge.handleShareIntent(single));
        // Duplicate same Intent instance should be ignored.
        assertFalse(bridge.handleShareIntent(single));

        JSONObject meta = new JSONObject(bridge.peekPendingShareMeta());
        assertTrue(meta.getBoolean("ready"));
        assertFalse(meta.getBoolean("processing"));
        assertEquals("android_share", meta.getString("source"));
        assertEquals("圃場チェック", meta.getString("title"));
        assertEquals("トマトの葉を確認", meta.getString("text"));
        String batchId = meta.getString("batchId");
        JSONArray files = meta.getJSONArray("files");
        assertEquals(1, files.length());
        assertTrue(files.getJSONObject(0).getString("name").endsWith(".jpg"));
        assertEquals("image/jpeg", files.getJSONObject(0).getString("mimeType"));

        String b64 = bridge.readPendingShareFileBase64(batchId, 0);
        assertFalse(b64.isEmpty());
        byte[] decoded = Base64.decode(b64, Base64.NO_WRAP);
        Bitmap parsed = BitmapFactory.decodeByteArray(decoded, 0, decoded.length);
        assertNotNull(parsed);
        assertEquals(40, parsed.getWidth());
        assertEquals(30, parsed.getHeight());
        parsed.recycle();

        File shareDir = new File(app.getCacheDir(), "pm_shared_incoming");
        assertTrue(shareDir.exists());
        assertEquals(1, shareDir.listFiles().length);

        bridge.ackPendingShare(batchId);
        JSONObject afterAck = new JSONObject(bridge.peekPendingShareMeta());
        assertFalse(afterAck.getBoolean("ready"));
        assertEquals("", bridge.readPendingShareFileBase64(batchId, 0));
        assertEquals(0, shareDir.listFiles().length);

        // Multiple image share
        Intent multi = new Intent(Intent.ACTION_SEND_MULTIPLE);
        multi.setType("image/*");
        ArrayList<Uri> uris = new ArrayList<>();
        uris.add(Uri.fromFile(pngFile));
        uris.add(Uri.fromFile(jpgFile));
        multi.putParcelableArrayListExtra(Intent.EXTRA_STREAM, uris);
        multi.putExtra(Intent.EXTRA_TEXT, "2枚テスト");

        assertTrue(bridge.handleShareIntent(multi));
        JSONObject multiMeta = new JSONObject(bridge.peekPendingShareMeta());
        assertTrue(multiMeta.getBoolean("ready"));
        assertEquals("2枚テスト", multiMeta.getString("text"));
        assertEquals(2, multiMeta.getJSONArray("files").length());
        String multiBatchId = multiMeta.getString("batchId");
        assertFalse(bridge.readPendingShareFileBase64(multiBatchId, 0).isEmpty());
        assertFalse(bridge.readPendingShareFileBase64(multiBatchId, 1).isEmpty());

        bridge.ackPendingShare(multiBatchId);
        assertEquals(0, shareDir.listFiles().length);
    }

    @Test
    public void untrustedOriginIsDenied() throws Exception {
        File pngFile = createTempImage("secret_check", Bitmap.CompressFormat.PNG, Color.BLUE);
        final boolean[] trusted = new boolean[] { true };
        NativeShareBridge bridge = new NativeShareBridge(app, null, () -> trusted[0], Runnable::run);

        Intent single = new Intent(Intent.ACTION_SEND);
        single.setType("image/png");
        single.putExtra(Intent.EXTRA_STREAM, Uri.fromFile(pngFile));
        assertTrue(bridge.handleShareIntent(single));

        String batchId = new JSONObject(bridge.peekPendingShareMeta()).getString("batchId");

        trusted[0] = false;
        JSONObject deniedMeta = new JSONObject(bridge.peekPendingShareMeta());
        assertFalse(deniedMeta.getBoolean("ready"));
        assertFalse(deniedMeta.getBoolean("processing"));
        assertEquals("", bridge.readPendingShareFileBase64(batchId, 0));
        bridge.ackPendingShare(batchId);

        // Pending batch must still exist once origin is trusted again.
        trusted[0] = true;
        JSONObject stillReady = new JSONObject(bridge.peekPendingShareMeta());
        assertTrue(stillReady.getBoolean("ready"));
        assertEquals(batchId, stillReady.getString("batchId"));
        bridge.ackPendingShare(batchId);
    }

    @Test
    public void receiverUrlClassificationMatchesWorkerAndSchedule() {
        assertTrue(NativeShareBridge.isShareReceiverUrl("https://jounetsu-map.pages.dev/worker"));
        assertTrue(NativeShareBridge.isShareReceiverUrl("https://jounetsu-map.pages.dev/worker.html"));
        assertTrue(NativeShareBridge.isShareReceiverUrl("https://jounetsu-map.pages.dev/worker?foo=1"));
        assertTrue(NativeShareBridge.isShareReceiverUrl("https://jounetsu-map.pages.dev/schedule"));
        assertTrue(NativeShareBridge.isShareReceiverUrl("https://jounetsu-map.pages.dev/schedule.html#top"));

        assertFalse(NativeShareBridge.isShareReceiverUrl("https://jounetsu-map.pages.dev/"));
        assertFalse(NativeShareBridge.isShareReceiverUrl("https://jounetsu-map.pages.dev/index.html"));
        assertFalse(NativeShareBridge.isShareReceiverUrl("https://jounetsu-map.pages.dev/admin.html"));
        assertFalse(NativeShareBridge.isShareReceiverUrl("https://evil.example/worker"));
        assertFalse(NativeShareBridge.isShareReceiverUrl(null));
    }
}

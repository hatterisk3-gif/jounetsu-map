package com.jounetsumap.worker;

import android.app.Activity;
import android.content.ClipData;
import android.content.ContentResolver;
import android.content.Context;
import android.content.Intent;
import android.database.Cursor;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Matrix;
import android.media.ExifInterface;
import android.net.Uri;
import android.os.Build;
import android.provider.OpenableColumns;
import android.util.Base64;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.concurrent.Executor;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.RejectedExecutionException;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.function.BooleanSupplier;
import org.json.JSONArray;
import org.json.JSONObject;

public class NativeShareBridge {

    static final String ALLOWED_ORIGIN_PREFIX = "https://jounetsu-map.pages.dev/";
    static final String WORKER_SHARE_URL = "https://jounetsu-map.pages.dev/worker";
    private static final int MAX_SHARED_FILES = 30;
    private static final int MAX_FULL_DIM = 1600;
    private static final int JPEG_QUALITY = 86;
    private static final long MAX_RAW_BYTES = 40L * 1024L * 1024L;
    private static final String SHARE_CACHE_DIR = "pm_shared_incoming";
    private static final long CACHE_CLEANUP_AGE_MS = 30L * 60L * 1000L;
    private static final String JS_NOTIFY_READY = "window.__pmNativeShareReady && window.__pmNativeShareReady();";

    private static final class SharedFileEntry {
        final String name;
        final String mimeType;
        final long lastModified;
        final File file;

        SharedFileEntry(String name, String mimeType, long lastModified, File file) {
            this.name = name;
            this.mimeType = mimeType;
            this.lastModified = lastModified;
            this.file = file;
        }
    }

    private static final class PendingShareBatch {
        final String batchId;
        final String title;
        final String text;
        final long receivedAt;
        final List<SharedFileEntry> files;

        PendingShareBatch(String batchId, String title, String text, long receivedAt, List<SharedFileEntry> files) {
            this.batchId = batchId;
            this.title = title;
            this.text = text;
            this.receivedAt = receivedAt;
            this.files = files;
        }
    }

    private final Context context;
    private final Activity activity;
    private final WebView webView;
    private final BooleanSupplier trustedOriginCheck;
    private final Executor executor;
    private final boolean ownsExecutor;
    private final Object lock = new Object();
    private final AtomicInteger batchCounter = new AtomicInteger(0);

    private Intent lastHandledIntent = null;
    private PendingShareBatch pendingBatch = null;
    private boolean processing = false;
    private int processingGeneration = 0;
    private volatile boolean pageLoadedOnce = false;

    public NativeShareBridge(Activity activity, WebView webView, BooleanSupplier trustedOriginCheck) {
        this.context = activity.getApplicationContext();
        this.activity = activity;
        this.webView = webView;
        this.trustedOriginCheck = trustedOriginCheck;
        this.executor = Executors.newSingleThreadExecutor();
        this.ownsExecutor = true;
    }

    NativeShareBridge(Context context, WebView webView, BooleanSupplier trustedOriginCheck, Executor executor) {
        this.context = context.getApplicationContext();
        this.activity = (context instanceof Activity) ? (Activity) context : null;
        this.webView = webView;
        this.trustedOriginCheck = trustedOriginCheck;
        this.executor = executor;
        this.ownsExecutor = false;
    }

    private boolean isTrustedOrigin() {
        return trustedOriginCheck != null && trustedOriginCheck.getAsBoolean();
    }

    static boolean isShareReceiverUrl(String url) {
        if (url == null || !url.startsWith(ALLOWED_ORIGIN_PREFIX)) {
            return false;
        }
        String rest = url.substring(ALLOWED_ORIGIN_PREFIX.length() - 1);
        int q = rest.indexOf('?');
        int h = rest.indexOf('#');
        int end = rest.length();
        if (q >= 0 && q < end) {
            end = q;
        }
        if (h >= 0 && h < end) {
            end = h;
        }
        String path = rest.substring(0, end);
        return "/worker".equals(path)
            || "/worker.html".equals(path)
            || "/schedule".equals(path)
            || "/schedule.html".equals(path);
    }

    @SuppressWarnings("deprecation")
    private List<Uri> extractImageUris(Intent intent) {
        Set<Uri> collected = new LinkedHashSet<>();
        String action = intent.getAction();
        if (Intent.ACTION_SEND.equals(action)) {
            Uri streamUri = Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU
                ? intent.getParcelableExtra(Intent.EXTRA_STREAM, Uri.class)
                : intent.getParcelableExtra(Intent.EXTRA_STREAM);
            if (streamUri != null) {
                collected.add(streamUri);
            }
        } else if (Intent.ACTION_SEND_MULTIPLE.equals(action)) {
            ArrayList<Uri> streamList = Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU
                ? intent.getParcelableArrayListExtra(Intent.EXTRA_STREAM, Uri.class)
                : intent.getParcelableArrayListExtra(Intent.EXTRA_STREAM);
            if (streamList != null) {
                for (Uri uri : streamList) {
                    if (uri != null) {
                        collected.add(uri);
                    }
                    if (collected.size() >= MAX_SHARED_FILES) {
                        break;
                    }
                }
            }
        }

        if (collected.size() < MAX_SHARED_FILES) {
            ClipData clipData = intent.getClipData();
            if (clipData != null) {
                int count = clipData.getItemCount();
                for (int i = 0; i < count && collected.size() < MAX_SHARED_FILES; i++) {
                    ClipData.Item item = clipData.getItemAt(i);
                    if (item != null && item.getUri() != null) {
                        collected.add(item.getUri());
                    }
                }
            }
        }

        List<Uri> result = new ArrayList<>();
        for (Uri uri : collected) {
            if (result.size() >= MAX_SHARED_FILES) {
                break;
            }
            if (isSupportedUri(uri)) {
                result.add(uri);
            }
        }
        return result;
    }

    private boolean isSupportedUri(Uri uri) {
        if (uri == null) {
            return false;
        }
        String scheme = uri.getScheme();
        return "content".equalsIgnoreCase(scheme) || "file".equalsIgnoreCase(scheme);
    }

    private String readTextExtra(Intent intent, String key) {
        try {
            CharSequence value = intent.getCharSequenceExtra(key);
            return value != null ? value.toString().trim() : "";
        } catch (Exception ignored) {
            return "";
        }
    }

    public boolean handleShareIntent(Intent intent) {
        if (intent == null) {
            return false;
        }
        String action = intent.getAction();
        if (!Intent.ACTION_SEND.equals(action) && !Intent.ACTION_SEND_MULTIPLE.equals(action)) {
            return false;
        }
        synchronized (lock) {
            if (intent == lastHandledIntent) {
                return false;
            }
        }

        List<Uri> uris = extractImageUris(intent);
        if (uris.isEmpty()) {
            return false;
        }

        String title = readTextExtra(intent, Intent.EXTRA_SUBJECT);
        String text = readTextExtra(intent, Intent.EXTRA_TEXT);
        final String batchId = "ns_" + System.currentTimeMillis() + "_" + batchCounter.incrementAndGet();
        final long receivedAt = System.currentTimeMillis();
        final int generation;

        synchronized (lock) {
            lastHandledIntent = intent;
            processingGeneration++;
            generation = processingGeneration;
            processing = true;
        }

        try {
            executor.execute(() -> processShareBatch(batchId, title, text, receivedAt, uris, generation));
            return true;
        } catch (RejectedExecutionException e) {
            synchronized (lock) {
                if (generation == processingGeneration) {
                    processing = false;
                }
            }
            return false;
        }
    }

    private void processShareBatch(
        String batchId,
        String title,
        String text,
        long receivedAt,
        List<Uri> uris,
        int generation
    ) {
        List<SharedFileEntry> normalizedFiles = new ArrayList<>();
        try {
            File cacheDir = new File(context.getCacheDir(), SHARE_CACHE_DIR);
            if (!cacheDir.exists()) {
                //noinspection ResultOfMethodCallIgnored
                cacheDir.mkdirs();
            }
            cleanupOldCacheFiles(cacheDir, System.currentTimeMillis());

            ContentResolver resolver = context.getContentResolver();
            for (int i = 0; i < uris.size(); i++) {
                Uri uri = uris.get(i);
                SharedFileEntry entry = normalizeSingleUri(resolver, cacheDir, batchId, i, uri, receivedAt);
                if (entry != null) {
                    normalizedFiles.add(entry);
                }
            }
        } catch (Exception ignored) {
        }

        boolean shouldDeliver = false;
        synchronized (lock) {
            if (generation != processingGeneration) {
                deleteEntries(normalizedFiles);
                return;
            }
            processing = false;
            if (!normalizedFiles.isEmpty()) {
                if (pendingBatch != null) {
                    deleteEntries(pendingBatch.files);
                }
                pendingBatch = new PendingShareBatch(batchId, title, text, receivedAt, normalizedFiles);
                shouldDeliver = true;
            } else {
                deleteEntries(normalizedFiles);
            }
        }

        if (shouldDeliver) {
            deliverToWebView();
        }
    }

    private void cleanupOldCacheFiles(File cacheDir, long now) {
        File[] files = cacheDir.listFiles();
        if (files == null) {
            return;
        }
        for (File file : files) {
            if (file != null && file.isFile() && (now - file.lastModified() > CACHE_CLEANUP_AGE_MS)) {
                //noinspection ResultOfMethodCallIgnored
                file.delete();
            }
        }
    }

    private String resolveDisplayName(ContentResolver resolver, Uri uri, int index) {
        String fallback = "shared_" + (index + 1) + ".jpg";
        try (Cursor cursor = resolver.query(uri, new String[] { OpenableColumns.DISPLAY_NAME }, null, null, null)) {
            if (cursor != null && cursor.moveToFirst()) {
                int idx = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME);
                if (idx >= 0) {
                    String raw = cursor.getString(idx);
                    if (raw != null && !raw.trim().isEmpty()) {
                        return normalizeJpgFileName(raw.trim(), fallback);
                    }
                }
            }
        } catch (Exception ignored) {
        }
        String lastSeg = uri.getLastPathSegment();
        if (lastSeg != null && !lastSeg.trim().isEmpty()) {
            return normalizeJpgFileName(lastSeg.trim(), fallback);
        }
        return fallback;
    }

    private String normalizeJpgFileName(String rawName, String fallback) {
        String name = rawName;
        int lastSlash = Math.max(name.lastIndexOf('/'), name.lastIndexOf('\\'));
        if (lastSlash >= 0) {
            name = name.substring(lastSlash + 1);
        }
        name = name.replaceAll("[<>:\"/\\\\|?*\\x00-\\x1F]", "_").trim();
        if (name.isEmpty()) {
            return fallback;
        }
        String lower = name.toLowerCase(Locale.ROOT);
        String[] exts = new String[] { ".jpeg", ".jpg", ".png", ".webp", ".gif", ".heic", ".heif", ".bmp" };
        for (String ext : exts) {
            if (lower.endsWith(ext) && name.length() > ext.length()) {
                name = name.substring(0, name.length() - ext.length());
                break;
            }
        }
        name = name.trim();
        return name.isEmpty() ? fallback : (name + ".jpg");
    }

    private SharedFileEntry normalizeSingleUri(
        ContentResolver resolver,
        File cacheDir,
        String batchId,
        int index,
        Uri uri,
        long receivedAt
    ) {
        File rawTemp = new File(cacheDir, "raw_" + batchId + "_" + index + ".tmp");
        File outFile = new File(cacheDir, "normalized_" + batchId + "_" + index + ".jpg");
        try {
            long copied = copyUriToTempFile(resolver, uri, rawTemp);
            if (copied <= 0L) {
                deleteFileQuietly(rawTemp);
                return null;
            }

            int rotation = readExifRotationDegrees(rawTemp);
            BitmapFactory.Options bounds = new BitmapFactory.Options();
            bounds.inJustDecodeBounds = true;
            BitmapFactory.decodeFile(rawTemp.getAbsolutePath(), bounds);
            int maxSide = Math.max(bounds.outWidth, bounds.outHeight);
            if (maxSide <= 0) {
                deleteFileQuietly(rawTemp);
                return null;
            }

            int sample = 1;
            while (maxSide / (sample * 2) >= MAX_FULL_DIM) {
                sample *= 2;
            }

            BitmapFactory.Options decodeOpts = new BitmapFactory.Options();
            decodeOpts.inSampleSize = sample;
            Bitmap bmp = BitmapFactory.decodeFile(rawTemp.getAbsolutePath(), decodeOpts);
            if (bmp == null) {
                deleteFileQuietly(rawTemp);
                return null;
            }

            bmp = rotateBitmapIfNeeded(bmp, rotation);
            int w = bmp.getWidth();
            int h = bmp.getHeight();
            if (Math.max(w, h) > MAX_FULL_DIM) {
                float scale = (float) MAX_FULL_DIM / (float) Math.max(w, h);
                int nw = Math.max(1, Math.round(w * scale));
                int nh = Math.max(1, Math.round(h * scale));
                Bitmap scaled = Bitmap.createScaledBitmap(bmp, nw, nh, true);
                if (scaled != bmp) {
                    bmp.recycle();
                }
                bmp = scaled;
            }

            try (FileOutputStream fos = new FileOutputStream(outFile)) {
                if (!bmp.compress(Bitmap.CompressFormat.JPEG, JPEG_QUALITY, fos)) {
                    bmp.recycle();
                    deleteFileQuietly(outFile);
                    deleteFileQuietly(rawTemp);
                    return null;
                }
            }
            bmp.recycle();

            String displayName = resolveDisplayName(resolver, uri, index);
            return new SharedFileEntry(displayName, "image/jpeg", receivedAt, outFile);
        } catch (Exception ignored) {
            deleteFileQuietly(outFile);
            return null;
        } finally {
            deleteFileQuietly(rawTemp);
        }
    }

    private long copyUriToTempFile(ContentResolver resolver, Uri uri, File dest) throws Exception {
        try (InputStream is = resolver.openInputStream(uri);
             FileOutputStream fos = new FileOutputStream(dest)) {
            if (is == null) {
                return -1L;
            }
            byte[] buf = new byte[16384];
            long total = 0L;
            int n;
            while ((n = is.read(buf)) != -1) {
                total += n;
                if (total > MAX_RAW_BYTES) {
                    return -1L;
                }
                fos.write(buf, 0, n);
            }
            fos.flush();
            return total;
        }
    }

    private int readExifRotationDegrees(File file) {
        try {
            ExifInterface exif = new ExifInterface(file.getAbsolutePath());
            int orient = exif.getAttributeInt(ExifInterface.TAG_ORIENTATION, ExifInterface.ORIENTATION_NORMAL);
            if (orient == ExifInterface.ORIENTATION_ROTATE_90) return 90;
            if (orient == ExifInterface.ORIENTATION_ROTATE_180) return 180;
            if (orient == ExifInterface.ORIENTATION_ROTATE_270) return 270;
        } catch (Exception ignored) {
        }
        return 0;
    }

    private Bitmap rotateBitmapIfNeeded(Bitmap bmp, int degrees) {
        if (degrees == 0) {
            return bmp;
        }
        Matrix matrix = new Matrix();
        matrix.postRotate(degrees);
        Bitmap rotated = Bitmap.createBitmap(bmp, 0, 0, bmp.getWidth(), bmp.getHeight(), matrix, true);
        if (rotated != bmp) {
            bmp.recycle();
        }
        return rotated;
    }

    private void deliverToWebView() {
        if (activity == null || webView == null) {
            return;
        }
        activity.runOnUiThread(() -> {
            if (!pageLoadedOnce) {
                return;
            }
            boolean hasBatch;
            synchronized (lock) {
                hasBatch = pendingBatch != null;
            }
            if (!hasBatch) {
                return;
            }
            String currentUrl = webView.getUrl();
            if (isShareReceiverUrl(currentUrl)) {
                webView.evaluateJavascript(JS_NOTIFY_READY, null);
            } else {
                webView.loadUrl(WORKER_SHARE_URL);
            }
        });
    }

    public void onPageLoaded(String url) {
        pageLoadedOnce = true;
        if (webView == null) {
            return;
        }
        boolean hasBatch;
        boolean isProcessing;
        synchronized (lock) {
            hasBatch = pendingBatch != null;
            isProcessing = processing;
        }
        if (!hasBatch && !isProcessing) {
            return;
        }
        if (!isShareReceiverUrl(url)) {
            webView.post(() -> webView.loadUrl(WORKER_SHARE_URL));
        } else if (hasBatch) {
            webView.post(() -> webView.evaluateJavascript(JS_NOTIFY_READY, null));
        }
    }

    @JavascriptInterface
    public String peekPendingShareMeta() {
        if (!isTrustedOrigin()) {
            return "{\"ready\":false,\"processing\":false}";
        }
        synchronized (lock) {
            try {
                JSONObject out = new JSONObject();
                if (pendingBatch != null) {
                    out.put("ready", true);
                    out.put("processing", false);
                    out.put("batchId", pendingBatch.batchId);
                    out.put("source", "android_share");
                    out.put("title", pendingBatch.title);
                    out.put("text", pendingBatch.text);
                    out.put("receivedAt", pendingBatch.receivedAt);
                    JSONArray files = new JSONArray();
                    for (int i = 0; i < pendingBatch.files.size(); i++) {
                        SharedFileEntry entry = pendingBatch.files.get(i);
                        JSONObject fObj = new JSONObject();
                        fObj.put("index", i);
                        fObj.put("name", entry.name);
                        fObj.put("mimeType", entry.mimeType);
                        fObj.put("lastModified", entry.lastModified);
                        files.put(fObj);
                    }
                    out.put("files", files);
                } else {
                    out.put("ready", false);
                    out.put("processing", processing);
                }
                return out.toString();
            } catch (Exception ignored) {
                return "{\"ready\":false,\"processing\":false}";
            }
        }
    }

    @JavascriptInterface
    public String readPendingShareFileBase64(String batchId, int index) {
        if (!isTrustedOrigin() || batchId == null) {
            return "";
        }
        File target;
        synchronized (lock) {
            if (pendingBatch == null || !batchId.equals(pendingBatch.batchId)) {
                return "";
            }
            if (index < 0 || index >= pendingBatch.files.size()) {
                return "";
            }
            target = pendingBatch.files.get(index).file;
            if (target == null || !target.exists()) {
                return "";
            }
            try (FileInputStream fis = new FileInputStream(target);
                 ByteArrayOutputStream baos = new ByteArrayOutputStream()) {
                byte[] buf = new byte[16384];
                int n;
                while ((n = fis.read(buf)) != -1) {
                    baos.write(buf, 0, n);
                }
                return Base64.encodeToString(baos.toByteArray(), Base64.NO_WRAP);
            } catch (Exception ignored) {
                return "";
            }
        }
    }

    @JavascriptInterface
    public void ackPendingShare(String batchId) {
        if (!isTrustedOrigin() || batchId == null) {
            return;
        }
        synchronized (lock) {
            if (pendingBatch != null && batchId.equals(pendingBatch.batchId)) {
                deleteEntries(pendingBatch.files);
                pendingBatch = null;
            }
        }
    }

    private void deleteEntries(List<SharedFileEntry> entries) {
        if (entries == null) {
            return;
        }
        for (SharedFileEntry entry : entries) {
            if (entry != null) {
                deleteFileQuietly(entry.file);
            }
        }
    }

    private void deleteFileQuietly(File file) {
        if (file == null) {
            return;
        }
        try {
            if (file.exists()) {
                //noinspection ResultOfMethodCallIgnored
                file.delete();
            }
        } catch (Exception ignored) {
        }
    }

    public void shutdown() {
        if (ownsExecutor && executor instanceof ExecutorService) {
            ((ExecutorService) executor).shutdownNow();
        }
    }
}

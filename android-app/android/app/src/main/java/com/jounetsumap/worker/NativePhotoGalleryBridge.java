package com.jounetsumap.worker;

import android.Manifest;
import android.app.Activity;
import android.content.ClipData;
import android.content.ContentResolver;
import android.content.ContentUris;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Matrix;
import android.media.ExifInterface;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;
import android.util.Size;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;
import androidx.core.content.FileProvider;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.HashSet;
import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.function.BooleanSupplier;
import org.json.JSONArray;
import org.json.JSONObject;

public class NativePhotoGalleryBridge {

    public static final int REQ_GALLERY_PERMISSION = 9101;
    public static final int REQ_CAMERA_PERMISSION = 9102;
    public static final int REQ_NATIVE_CAMERA = 9103;
    private static final int MAX_CACHE_ENTRIES = 1500;
    private static final int MAX_SCAN_PER_CALL = 400;
    private static final int MAX_FULL_DIM = 1600;
    private static final String CACHE_FILE_NAME = "photo_sha256_cache.json";
    private static final String CAMERA_PREFS = "pm_camera_capture_prefs";
    private static final String KEY_PENDING_CAPTURE_PATH = "pending_capture_path";
    private static final String KEY_PENDING_CAPTURE_TS = "pending_capture_ts";
    private static final String KEY_PENDING_CAPTURE_READY = "pending_capture_ready";
    private static final long PENDING_CAPTURE_MAX_AGE_MS = 15L * 60L * 1000L;
    private static final long PENDING_CAPTURE_CLEANUP_AGE_MS = 30L * 60L * 1000L;

    private final Activity activity;
    private final WebView webView;
    private final BooleanSupplier trustedOriginCheck;
    private final ExecutorService executor = Executors.newSingleThreadExecutor();
    private final LinkedHashMap<String, String> shaCache = new LinkedHashMap<>(256, 0.75f, true);
    private boolean cacheLoaded = false;
    private volatile String pendingPermCallbackId = null;
    private volatile String pendingCameraPermCallbackId = null;
    private volatile String pendingCameraCallbackId = null;
    private volatile String pendingCameraFilePath = null;

    public NativePhotoGalleryBridge(Activity activity, WebView webView, BooleanSupplier trustedOriginCheck) {
        this.activity = activity;
        this.webView = webView;
        this.trustedOriginCheck = trustedOriginCheck;
    }

    private boolean isTrustedOrigin() {
        return trustedOriginCheck != null && trustedOriginCheck.getAsBoolean();
    }

    private void deliverCallback(final String callbackId, final String jsonPayload) {
        if (callbackId == null || webView == null) return;
        final String qId = JSONObject.quote(callbackId);
        final String payload = (jsonPayload != null && !jsonPayload.isEmpty()) ? jsonPayload : "{}";
        activity.runOnUiThread(() -> {
            if (webView != null) {
                webView.evaluateJavascript(
                    "window.__pmAndroidGalleryCallback && window.__pmAndroidGalleryCallback(" + qId + ", " + payload + ");",
                    null
                );
            }
        });
    }

    private boolean hasGalleryPermission() {
        if (Build.VERSION.SDK_INT >= 34) {
            boolean full = ContextCompat.checkSelfPermission(activity, Manifest.permission.READ_MEDIA_IMAGES) == PackageManager.PERMISSION_GRANTED;
            boolean partial = ContextCompat.checkSelfPermission(activity, Manifest.permission.READ_MEDIA_VISUAL_USER_SELECTED) == PackageManager.PERMISSION_GRANTED;
            return full || partial;
        }
        if (Build.VERSION.SDK_INT >= 33) {
            return ContextCompat.checkSelfPermission(activity, Manifest.permission.READ_MEDIA_IMAGES) == PackageManager.PERMISSION_GRANTED;
        }
        return ContextCompat.checkSelfPermission(activity, Manifest.permission.READ_EXTERNAL_STORAGE) == PackageManager.PERMISSION_GRANTED;
    }

    @JavascriptInterface
    public void requestPermission(final String callbackId) {
        if (!isTrustedOrigin()) {
            deliverCallback(callbackId, "{\"granted\":false}");
            return;
        }
        if (hasGalleryPermission()) {
            deliverCallback(callbackId, "{\"granted\":true}");
            return;
        }
        pendingPermCallbackId = callbackId;
        activity.runOnUiThread(() -> {
            if (Build.VERSION.SDK_INT >= 33) {
                ActivityCompat.requestPermissions(
                    activity,
                    new String[] { Manifest.permission.READ_MEDIA_IMAGES },
                    REQ_GALLERY_PERMISSION
                );
            } else {
                ActivityCompat.requestPermissions(
                    activity,
                    new String[] { Manifest.permission.READ_EXTERNAL_STORAGE },
                    REQ_GALLERY_PERMISSION
                );
            }
        });
    }

    public boolean handlePermissionResult(int requestCode, String[] permissions, int[] grantResults) {
        if (requestCode == REQ_GALLERY_PERMISSION) {
            String cbId = pendingPermCallbackId;
            pendingPermCallbackId = null;
            boolean granted = hasGalleryPermission();
            if (cbId != null) {
                deliverCallback(cbId, "{\"granted\":" + (granted ? "true" : "false") + "}");
            }
            return true;
        }
        if (requestCode == REQ_CAMERA_PERMISSION) {
            String cbId = pendingCameraPermCallbackId;
            pendingCameraPermCallbackId = null;
            if (cbId == null) return true;
            if (hasCameraPermission()) {
                launchCameraCapture(cbId);
            } else {
                deliverCallback(cbId, "{\"ok\":false,\"error\":\"カメラの許可がありません\"}");
            }
            return true;
        }
        return false;
    }

    private boolean hasCameraPermission() {
        return ContextCompat.checkSelfPermission(activity, Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED;
    }

    private SharedPreferences getCameraPrefs() {
        return activity.getSharedPreferences(CAMERA_PREFS, Context.MODE_PRIVATE);
    }

    private void savePendingCapturePref(String path, long ts, boolean ready) {
        try {
            getCameraPrefs()
                .edit()
                .putString(KEY_PENDING_CAPTURE_PATH, path != null ? path : "")
                .putLong(KEY_PENDING_CAPTURE_TS, ts)
                .putBoolean(KEY_PENDING_CAPTURE_READY, ready)
                .commit();
        } catch (Exception ignored) { }
    }

    private void clearPendingCapturePref() {
        try {
            getCameraPrefs()
                .edit()
                .remove(KEY_PENDING_CAPTURE_PATH)
                .remove(KEY_PENDING_CAPTURE_TS)
                .remove(KEY_PENDING_CAPTURE_READY)
                .commit();
        } catch (Exception ignored) { }
    }

    private void deleteFileQuietly(String path) {
        if (path == null || path.isEmpty()) return;
        try {
            File f = new File(path);
            if (f.exists()) {
                //noinspection ResultOfMethodCallIgnored
                f.delete();
            }
        } catch (Exception ignored) { }
    }

    private int readExifRotationDegrees(File file) {
        if (file == null || !file.exists()) return 0;
        try {
            ExifInterface exif = new ExifInterface(file.getAbsolutePath());
            int orient = exif.getAttributeInt(ExifInterface.TAG_ORIENTATION, ExifInterface.ORIENTATION_NORMAL);
            if (orient == ExifInterface.ORIENTATION_ROTATE_90) return 90;
            if (orient == ExifInterface.ORIENTATION_ROTATE_180) return 180;
            if (orient == ExifInterface.ORIENTATION_ROTATE_270) return 270;
        } catch (Exception ignored) { }
        return 0;
    }

    private String computeSha256ShortForFile(File file) {
        if (file == null || !file.exists()) return "";
        try (InputStream is = new FileInputStream(file)) {
            MessageDigest md = MessageDigest.getInstance("SHA-256");
            byte[] buf = new byte[16384];
            int n;
            while ((n = is.read(buf)) > 0) {
                md.update(buf, 0, n);
            }
            byte[] digest = md.digest();
            StringBuilder sb = new StringBuilder(32);
            int len = Math.min(16, digest.length);
            for (int i = 0; i < len; i++) {
                sb.append(String.format("%02x", digest[i] & 0xff));
            }
            return sb.toString();
        } catch (Exception ignored) {
            return "";
        }
    }

    private JSONObject encodeCapturedFileToJson(File file) throws Exception {
        if (file == null || !file.exists() || file.length() <= 1024L) {
            return null;
        }
        String sha256 = computeSha256ShortForFile(file);
        int rotation = readExifRotationDegrees(file);

        BitmapFactory.Options bounds = new BitmapFactory.Options();
        bounds.inJustDecodeBounds = true;
        BitmapFactory.decodeFile(file.getAbsolutePath(), bounds);
        int maxSide = Math.max(bounds.outWidth, bounds.outHeight);
        if (maxSide <= 0) {
            return null;
        }
        int sample = 1;
        while (maxSide / (sample * 2) >= MAX_FULL_DIM) {
            sample *= 2;
        }

        BitmapFactory.Options opts = new BitmapFactory.Options();
        opts.inSampleSize = sample;
        Bitmap bmp = BitmapFactory.decodeFile(file.getAbsolutePath(), opts);
        if (bmp == null) {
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
            if (scaled != bmp) bmp.recycle();
            bmp = scaled;
        }

        ByteArrayOutputStream baos = new ByteArrayOutputStream();
        bmp.compress(Bitmap.CompressFormat.JPEG, 88, baos);
        bmp.recycle();

        String b64 = Base64.encodeToString(baos.toByteArray(), Base64.NO_WRAP);
        JSONObject fileObj = new JSONObject();
        fileObj.put("id", "cap_" + file.lastModified());
        fileObj.put("name", file.getName());
        fileObj.put("mimeType", "image/jpeg");
        fileObj.put("lastModified", file.lastModified() > 0 ? file.lastModified() : System.currentTimeMillis());
        fileObj.put("sha256", sha256);
        fileObj.put("dataBase64", b64);
        return fileObj;
    }

    private void launchCameraCapture(final String callbackId) {
        activity.runOnUiThread(() -> {
            File outFile = null;
            try {
                File baseDir = activity.getExternalFilesDir(Environment.DIRECTORY_PICTURES);
                if (baseDir == null) {
                    baseDir = activity.getCacheDir();
                }
                File captureDir = new File(baseDir, "pm_pending_capture");
                if (!captureDir.exists()) {
                    //noinspection ResultOfMethodCallIgnored
                    captureDir.mkdirs();
                }
                long now = System.currentTimeMillis();
                File[] existing = captureDir.listFiles();
                if (existing != null) {
                    for (File old : existing) {
                        if (old != null && old.isFile() && (now - old.lastModified() > PENDING_CAPTURE_CLEANUP_AGE_MS)) {
                            //noinspection ResultOfMethodCallIgnored
                            old.delete();
                        }
                    }
                }
                String stamp = new SimpleDateFormat("yyyyMMdd_HHmmss_SSS", Locale.US).format(new Date(now));
                outFile = new File(captureDir, "CAP_" + stamp + ".jpg");
                if (!outFile.exists()) {
                    //noinspection ResultOfMethodCallIgnored
                    outFile.createNewFile();
                }
                Uri imageUri = FileProvider.getUriForFile(
                    activity,
                    activity.getPackageName() + ".fileprovider",
                    outFile
                );
                Intent intent = new Intent(MediaStore.ACTION_IMAGE_CAPTURE);
                if (intent.resolveActivity(activity.getPackageManager()) == null) {
                    deleteFileQuietly(outFile.getAbsolutePath());
                    clearPendingCapturePref();
                    deliverCallback(callbackId, "{\"ok\":false,\"fallback\":true,\"error\":\"標準カメラを起動できませんでした\"}");
                    return;
                }
                intent.putExtra(MediaStore.EXTRA_OUTPUT, imageUri);
                intent.setClipData(ClipData.newRawUri("photo", imageUri));
                intent.addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION | Intent.FLAG_GRANT_READ_URI_PERMISSION);

                savePendingCapturePref(outFile.getAbsolutePath(), now, false);
                pendingCameraCallbackId = callbackId;
                pendingCameraFilePath = outFile.getAbsolutePath();
                activity.startActivityForResult(intent, REQ_NATIVE_CAMERA);
            } catch (Exception e) {
                if (outFile != null) {
                    deleteFileQuietly(outFile.getAbsolutePath());
                }
                pendingCameraCallbackId = null;
                pendingCameraFilePath = null;
                clearPendingCapturePref();
                deliverCallback(callbackId, "{\"ok\":false,\"fallback\":true,\"error\":\"標準カメラを起動できませんでした\"}");
            }
        });
    }

    @JavascriptInterface
    public void capturePhoto(final String callbackId) {
        if (!isTrustedOrigin()) {
            deliverCallback(callbackId, "{\"ok\":false,\"error\":\"許可されていないオリジンです\"}");
            return;
        }
        if (hasCameraPermission()) {
            launchCameraCapture(callbackId);
            return;
        }
        pendingCameraPermCallbackId = callbackId;
        activity.runOnUiThread(() -> ActivityCompat.requestPermissions(
            activity,
            new String[] { Manifest.permission.CAMERA },
            REQ_CAMERA_PERMISSION
        ));
    }

    public boolean handleCameraActivityResult(int requestCode, int resultCode, Intent data) {
        if (requestCode != REQ_NATIVE_CAMERA) return false;
        final String cbId = pendingCameraCallbackId;
        pendingCameraCallbackId = null;
        String path = pendingCameraFilePath;
        pendingCameraFilePath = null;
        if (path == null || path.isEmpty()) {
            path = getCameraPrefs().getString(KEY_PENDING_CAPTURE_PATH, "");
        }
        if (resultCode != Activity.RESULT_OK) {
            deleteFileQuietly(path);
            clearPendingCapturePref();
            if (cbId != null) {
                deliverCallback(cbId, "{\"ok\":false,\"canceled\":true}");
            }
            return true;
        }
        if (cbId == null) {
            if (path != null && !path.isEmpty()) {
                savePendingCapturePref(path, System.currentTimeMillis(), true);
            }
            return true;
        }
        final String finalPath = path;
        executor.execute(() -> {
            try {
                File f = (finalPath != null && !finalPath.isEmpty()) ? new File(finalPath) : null;
                JSONObject fileObj = encodeCapturedFileToJson(f);
                deleteFileQuietly(finalPath);
                clearPendingCapturePref();
                if (fileObj == null) {
                    deliverCallback(cbId, "{\"ok\":false,\"error\":\"撮影した写真の読み込みに失敗しました\"}");
                    return;
                }
                JSONObject out = new JSONObject();
                out.put("ok", true);
                out.put("file", fileObj);
                deliverCallback(cbId, out.toString());
            } catch (Exception e) {
                deleteFileQuietly(finalPath);
                clearPendingCapturePref();
                try {
                    JSONObject err = new JSONObject();
                    err.put("ok", false);
                    err.put("error", e.getMessage() != null ? e.getMessage() : "撮影した写真の読み込みに失敗しました");
                    deliverCallback(cbId, err.toString());
                } catch (Exception ignored) { }
            }
        });
        return true;
    }

    @JavascriptInterface
    public void consumePendingCapturedPhoto(final String callbackId) {
        if (!isTrustedOrigin()) {
            deliverCallback(callbackId, "{\"ok\":true,\"hasPhoto\":false}");
            return;
        }
        executor.execute(() -> {
            if (pendingCameraCallbackId != null) {
                deliverCallback(callbackId, "{\"ok\":true,\"hasPhoto\":false}");
                return;
            }
            SharedPreferences prefs = getCameraPrefs();
            String path = prefs.getString(KEY_PENDING_CAPTURE_PATH, "");
            long ts = prefs.getLong(KEY_PENDING_CAPTURE_TS, 0L);
            if (path == null || path.isEmpty()) {
                deliverCallback(callbackId, "{\"ok\":true,\"hasPhoto\":false}");
                return;
            }
            if (ts <= 0L || (System.currentTimeMillis() - ts > PENDING_CAPTURE_MAX_AGE_MS)) {
                deleteFileQuietly(path);
                clearPendingCapturePref();
                deliverCallback(callbackId, "{\"ok\":true,\"hasPhoto\":false}");
                return;
            }
            File f = new File(path);
            if (!f.exists() || f.length() <= 1024L) {
                deleteFileQuietly(path);
                clearPendingCapturePref();
                deliverCallback(callbackId, "{\"ok\":true,\"hasPhoto\":false}");
                return;
            }
            try {
                JSONObject fileObj = encodeCapturedFileToJson(f);
                deleteFileQuietly(path);
                clearPendingCapturePref();
                if (fileObj == null) {
                    deliverCallback(callbackId, "{\"ok\":true,\"hasPhoto\":false}");
                    return;
                }
                JSONObject out = new JSONObject();
                out.put("ok", true);
                out.put("hasPhoto", true);
                out.put("file", fileObj);
                deliverCallback(callbackId, out.toString());
            } catch (Exception e) {
                deleteFileQuietly(path);
                clearPendingCapturePref();
                deliverCallback(callbackId, "{\"ok\":true,\"hasPhoto\":false}");
            }
        });
    }

    private synchronized void ensureCacheLoaded() {
        if (cacheLoaded) return;
        cacheLoaded = true;
        File f = new File(activity.getFilesDir(), CACHE_FILE_NAME);
        if (!f.exists()) return;
        try (FileInputStream fis = new FileInputStream(f)) {
            byte[] buf = new byte[(int) Math.min(f.length(), 2 * 1024 * 1024)];
            int readTotal = 0;
            while (readTotal < buf.length) {
                int r = fis.read(buf, readTotal, buf.length - readTotal);
                if (r <= 0) break;
                readTotal += r;
            }
            if (readTotal > 0) {
                JSONObject obj = new JSONObject(new String(buf, 0, readTotal, StandardCharsets.UTF_8));
                Iterator<String> keys = obj.keys();
                while (keys.hasNext()) {
                    String k = keys.next();
                    String v = obj.optString(k, "");
                    if (!k.isEmpty() && !v.isEmpty()) {
                        shaCache.put(k, v);
                    }
                }
                trimCacheLocked();
            }
        } catch (Exception ignored) { }
    }

    private synchronized void trimCacheLocked() {
        while (shaCache.size() > MAX_CACHE_ENTRIES) {
            Iterator<String> it = shaCache.keySet().iterator();
            if (!it.hasNext()) break;
            it.next();
            it.remove();
        }
    }

    private synchronized void persistCacheLocked() {
        trimCacheLocked();
        File f = new File(activity.getFilesDir(), CACHE_FILE_NAME);
        try {
            JSONObject obj = new JSONObject();
            for (Map.Entry<String, String> entry : shaCache.entrySet()) {
                obj.put(entry.getKey(), entry.getValue());
            }
            try (FileOutputStream fos = new FileOutputStream(f)) {
                fos.write(obj.toString().getBytes(StandardCharsets.UTF_8));
            }
        } catch (Exception ignored) { }
    }

    private String getOrComputeSha256Short(ContentResolver resolver, long id, long dateModified, long size, boolean[] cacheDirtyOut) {
        ensureCacheLoaded();
        String cacheKey = id + ":" + dateModified + ":" + size;
        synchronized (this) {
            String cached = shaCache.get(cacheKey);
            if (cached != null && !cached.isEmpty()) {
                return cached;
            }
        }
        Uri uri = ContentUris.withAppendedId(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, id);
        String computed = "";
        try (InputStream is = resolver.openInputStream(uri)) {
            if (is != null) {
                MessageDigest md = MessageDigest.getInstance("SHA-256");
                byte[] buf = new byte[16384];
                int n;
                while ((n = is.read(buf)) > 0) {
                    md.update(buf, 0, n);
                }
                byte[] digest = md.digest();
                StringBuilder sb = new StringBuilder(32);
                int len = Math.min(16, digest.length);
                for (int i = 0; i < len; i++) {
                    sb.append(String.format("%02x", digest[i] & 0xff));
                }
                computed = sb.toString();
            }
        } catch (Exception ignored) { }
        if (!computed.isEmpty()) {
            synchronized (this) {
                shaCache.put(cacheKey, computed);
                trimCacheLocked();
            }
            if (cacheDirtyOut != null && cacheDirtyOut.length > 0) {
                cacheDirtyOut[0] = true;
            }
        }
        return computed;
    }

    private static Bitmap rotateBitmapIfNeeded(Bitmap bmp, int orientation) {
        if (bmp == null || orientation == 0) return bmp;
        try {
            Matrix m = new Matrix();
            m.postRotate(orientation);
            Bitmap rotated = Bitmap.createBitmap(bmp, 0, 0, bmp.getWidth(), bmp.getHeight(), m, true);
            if (rotated != bmp) bmp.recycle();
            return rotated;
        } catch (Exception e) {
            return bmp;
        }
    }

    private String loadThumbnailDataUrl(ContentResolver resolver, Uri uri, int orientation) {
        Bitmap bmp = null;
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                try {
                    bmp = resolver.loadThumbnail(uri, new Size(220, 220), null);
                } catch (Exception ignored) { }
            }
            if (bmp == null) {
                BitmapFactory.Options bounds = new BitmapFactory.Options();
                bounds.inJustDecodeBounds = true;
                try (InputStream is1 = resolver.openInputStream(uri)) {
                    if (is1 != null) BitmapFactory.decodeStream(is1, null, bounds);
                }
                int maxSide = Math.max(bounds.outWidth, bounds.outHeight);
                int sample = 1;
                while (maxSide / (sample * 2) >= 220) {
                    sample *= 2;
                }
                BitmapFactory.Options opts = new BitmapFactory.Options();
                opts.inSampleSize = sample;
                try (InputStream is2 = resolver.openInputStream(uri)) {
                    if (is2 != null) bmp = BitmapFactory.decodeStream(is2, null, opts);
                }
                if (bmp != null) {
                    bmp = rotateBitmapIfNeeded(bmp, orientation);
                }
            }
            if (bmp == null) return "";
            ByteArrayOutputStream baos = new ByteArrayOutputStream();
            bmp.compress(Bitmap.CompressFormat.JPEG, 65, baos);
            bmp.recycle();
            return "data:image/jpeg;base64," + Base64.encodeToString(baos.toByteArray(), Base64.NO_WRAP);
        } catch (Exception e) {
            if (bmp != null && !bmp.isRecycled()) bmp.recycle();
            return "";
        }
    }

    @JavascriptInterface
    public void listPhotos(final String callbackId, final int limit, final int cursorOffset, final String excludeSha256Json, final boolean includeSent) {
        if (!isTrustedOrigin()) {
            deliverCallback(callbackId, "{\"ok\":false,\"error\":\"許可されていないオリジンです\"}");
            return;
        }
        executor.execute(() -> {
            try {
                if (!hasGalleryPermission()) {
                    JSONObject errObj = new JSONObject();
                    errObj.put("ok", false);
                    errObj.put("error", "写真へのアクセス許可がありません");
                    deliverCallback(callbackId, errObj.toString());
                    return;
                }

                Set<String> excludeSet = new HashSet<>();
                if (excludeSha256Json != null && !excludeSha256Json.trim().isEmpty()) {
                    try {
                        JSONArray arr = new JSONArray(excludeSha256Json);
                        for (int i = 0; i < arr.length(); i++) {
                            String h = arr.optString(i, "").trim().toLowerCase();
                            if (!h.isEmpty()) excludeSet.add(h);
                        }
                    } catch (Exception ignored) { }
                }

                int safeLimit = Math.max(1, Math.min(100, limit));
                int safeOffset = Math.max(0, cursorOffset);
                ContentResolver resolver = activity.getContentResolver();

                String[] projection = new String[] {
                    MediaStore.Images.Media._ID,
                    MediaStore.Images.Media.DISPLAY_NAME,
                    MediaStore.Images.Media.DATE_TAKEN,
                    MediaStore.Images.Media.DATE_MODIFIED,
                    MediaStore.Images.Media.SIZE,
                    MediaStore.Images.Media.MIME_TYPE,
                    MediaStore.Images.Media.WIDTH,
                    MediaStore.Images.Media.HEIGHT,
                    MediaStore.Images.Media.BUCKET_DISPLAY_NAME,
                    MediaStore.Images.Media.ORIENTATION
                };

                String sortOrder = MediaStore.Images.Media.DATE_TAKEN + " DESC, " + MediaStore.Images.Media.DATE_MODIFIED + " DESC";
                JSONArray items = new JSONArray();
                int hiddenSentCount = 0;
                int scanned = 0;
                int nextCursor = safeOffset;
                boolean hasMore = false;
                boolean[] cacheDirty = new boolean[] { false };

                try (Cursor cursor = resolver.query(
                    MediaStore.Images.Media.EXTERNAL_CONTENT_URI,
                    projection,
                    null,
                    null,
                    sortOrder
                )) {
                    if (cursor != null) {
                        int totalCount = cursor.getCount();
                        if (safeOffset < totalCount && cursor.moveToPosition(safeOffset)) {
                            int idCol = cursor.getColumnIndexOrThrow(MediaStore.Images.Media._ID);
                            int nameCol = cursor.getColumnIndex(MediaStore.Images.Media.DISPLAY_NAME);
                            int takenCol = cursor.getColumnIndex(MediaStore.Images.Media.DATE_TAKEN);
                            int modCol = cursor.getColumnIndex(MediaStore.Images.Media.DATE_MODIFIED);
                            int sizeCol = cursor.getColumnIndex(MediaStore.Images.Media.SIZE);
                            int bucketCol = cursor.getColumnIndex(MediaStore.Images.Media.BUCKET_DISPLAY_NAME);
                            int orientCol = cursor.getColumnIndex(MediaStore.Images.Media.ORIENTATION);

                            do {
                                if (items.length() >= safeLimit || scanned >= MAX_SCAN_PER_CALL) {
                                    break;
                                }
                                int pos = cursor.getPosition();
                                nextCursor = pos + 1;
                                scanned++;

                                long id = cursor.getLong(idCol);
                                long size = sizeCol >= 0 ? cursor.getLong(sizeCol) : 0L;
                                if (size <= 0L) continue;

                                String name = nameCol >= 0 ? cursor.getString(nameCol) : ("photo_" + id + ".jpg");
                                long dateTaken = takenCol >= 0 ? cursor.getLong(takenCol) : 0L;
                                long dateMod = modCol >= 0 ? cursor.getLong(modCol) : 0L;
                                long dateMs = dateTaken > 0L ? dateTaken : (dateMod * 1000L);
                                String bucket = bucketCol >= 0 ? cursor.getString(bucketCol) : "";
                                int orientation = orientCol >= 0 ? cursor.getInt(orientCol) : 0;

                                String sha256 = getOrComputeSha256Short(resolver, id, dateMod, size, cacheDirty);
                                boolean isSent = !sha256.isEmpty() && excludeSet.contains(sha256.toLowerCase());
                                if (isSent && !includeSent) {
                                    hiddenSentCount++;
                                    continue;
                                }

                                Uri uri = ContentUris.withAppendedId(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, id);
                                String thumb = loadThumbnailDataUrl(resolver, uri, orientation);
                                if (thumb.isEmpty()) continue;

                                JSONObject item = new JSONObject();
                                item.put("id", String.valueOf(id));
                                item.put("name", name != null ? name : ("photo_" + id + ".jpg"));
                                item.put("dateMs", dateMs);
                                item.put("size", size);
                                item.put("bucket", bucket != null ? bucket : "");
                                item.put("sha256", sha256);
                                item.put("isSent", isSent);
                                item.put("thumb", thumb);
                                items.put(item);
                            } while (cursor.moveToNext());

                            hasMore = nextCursor < totalCount;
                        }
                    }
                }

                if (cacheDirty[0]) {
                    persistCacheLocked();
                }

                JSONObject out = new JSONObject();
                out.put("ok", true);
                out.put("items", items);
                out.put("hiddenSentCount", hiddenSentCount);
                out.put("nextCursor", nextCursor);
                out.put("hasMore", hasMore);
                deliverCallback(callbackId, out.toString());
            } catch (Exception e) {
                try {
                    JSONObject errObj = new JSONObject();
                    errObj.put("ok", false);
                    errObj.put("error", e.getMessage() != null ? e.getMessage() : "写真一覧の取得に失敗しました");
                    deliverCallback(callbackId, errObj.toString());
                } catch (Exception ignored) { }
            }
        });
    }

    @JavascriptInterface
    public void readPhotos(final String callbackId, final String idsJson) {
        if (!isTrustedOrigin()) {
            deliverCallback(callbackId, "{\"ok\":false,\"error\":\"許可されていないオリジンです\"}");
            return;
        }
        executor.execute(() -> {
            try {
                if (!hasGalleryPermission()) {
                    JSONObject errObj = new JSONObject();
                    errObj.put("ok", false);
                    errObj.put("error", "写真へのアクセス許可がありません");
                    deliverCallback(callbackId, errObj.toString());
                    return;
                }

                JSONArray idsArr = new JSONArray(idsJson != null ? idsJson : "[]");
                ContentResolver resolver = activity.getContentResolver();
                JSONArray files = new JSONArray();
                boolean[] cacheDirty = new boolean[] { false };

                String[] projection = new String[] {
                    MediaStore.Images.Media._ID,
                    MediaStore.Images.Media.DISPLAY_NAME,
                    MediaStore.Images.Media.DATE_MODIFIED,
                    MediaStore.Images.Media.SIZE,
                    MediaStore.Images.Media.ORIENTATION
                };

                for (int i = 0; i < idsArr.length(); i++) {
                    String idStr = idsArr.optString(i, "").trim();
                    if (idStr.isEmpty()) continue;
                    long id;
                    try {
                        id = Long.parseLong(idStr);
                    } catch (NumberFormatException nfe) {
                        continue;
                    }

                    Uri uri = ContentUris.withAppendedId(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, id);
                    String name = "photo_" + id + ".jpg";
                    long dateMod = 0L;
                    long size = 0L;
                    int orientation = 0;

                    try (Cursor c = resolver.query(uri, projection, null, null, null)) {
                        if (c != null && c.moveToFirst()) {
                            int nameCol = c.getColumnIndex(MediaStore.Images.Media.DISPLAY_NAME);
                            int modCol = c.getColumnIndex(MediaStore.Images.Media.DATE_MODIFIED);
                            int sizeCol = c.getColumnIndex(MediaStore.Images.Media.SIZE);
                            int orientCol = c.getColumnIndex(MediaStore.Images.Media.ORIENTATION);
                            if (nameCol >= 0 && c.getString(nameCol) != null) name = c.getString(nameCol);
                            if (modCol >= 0) dateMod = c.getLong(modCol);
                            if (sizeCol >= 0) size = c.getLong(sizeCol);
                            if (orientCol >= 0) orientation = c.getInt(orientCol);
                        }
                    }

                    String sha256 = getOrComputeSha256Short(resolver, id, dateMod, size, cacheDirty);

                    BitmapFactory.Options bounds = new BitmapFactory.Options();
                    bounds.inJustDecodeBounds = true;
                    try (InputStream is1 = resolver.openInputStream(uri)) {
                        if (is1 != null) BitmapFactory.decodeStream(is1, null, bounds);
                    }
                    int maxSide = Math.max(bounds.outWidth, bounds.outHeight);
                    int sample = 1;
                    while (maxSide / (sample * 2) >= MAX_FULL_DIM) {
                        sample *= 2;
                    }

                    BitmapFactory.Options opts = new BitmapFactory.Options();
                    opts.inSampleSize = sample;
                    Bitmap bmp = null;
                    try (InputStream is2 = resolver.openInputStream(uri)) {
                        if (is2 != null) bmp = BitmapFactory.decodeStream(is2, null, opts);
                    }
                    if (bmp == null) continue;

                    bmp = rotateBitmapIfNeeded(bmp, orientation);
                    int w = bmp.getWidth();
                    int h = bmp.getHeight();
                    if (Math.max(w, h) > MAX_FULL_DIM) {
                        float scale = (float) MAX_FULL_DIM / (float) Math.max(w, h);
                        int nw = Math.max(1, Math.round(w * scale));
                        int nh = Math.max(1, Math.round(h * scale));
                        Bitmap scaled = Bitmap.createScaledBitmap(bmp, nw, nh, true);
                        if (scaled != bmp) bmp.recycle();
                        bmp = scaled;
                    }

                    ByteArrayOutputStream baos = new ByteArrayOutputStream();
                    bmp.compress(Bitmap.CompressFormat.JPEG, 88, baos);
                    bmp.recycle();

                    String b64 = Base64.encodeToString(baos.toByteArray(), Base64.NO_WRAP);
                    String outName = name.replaceAll("\\.[^.]+$", "") + ".jpg";

                    JSONObject fileObj = new JSONObject();
                    fileObj.put("id", String.valueOf(id));
                    fileObj.put("name", outName);
                    fileObj.put("mimeType", "image/jpeg");
                    fileObj.put("lastModified", dateMod > 0 ? dateMod * 1000L : System.currentTimeMillis());
                    fileObj.put("sha256", sha256);
                    fileObj.put("dataBase64", b64);
                    files.put(fileObj);
                }

                if (cacheDirty[0]) {
                    persistCacheLocked();
                }

                JSONObject out = new JSONObject();
                out.put("ok", true);
                out.put("files", files);
                deliverCallback(callbackId, out.toString());
            } catch (Exception e) {
                try {
                    JSONObject errObj = new JSONObject();
                    errObj.put("ok", false);
                    errObj.put("error", e.getMessage() != null ? e.getMessage() : "写真の読み込みに失敗しました");
                    deliverCallback(callbackId, errObj.toString());
                } catch (Exception ignored) { }
            }
        });
    }

    public void shutdown() {
        executor.shutdownNow();
    }
}

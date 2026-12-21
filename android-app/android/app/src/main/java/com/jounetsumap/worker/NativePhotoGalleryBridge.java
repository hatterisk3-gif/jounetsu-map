package com.jounetsumap.worker;

import android.Manifest;
import android.app.Activity;
import android.content.ContentResolver;
import android.content.ContentUris;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Matrix;
import android.net.Uri;
import android.os.Build;
import android.provider.MediaStore;
import android.util.Base64;
import android.util.Size;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.HashSet;
import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.function.BooleanSupplier;
import org.json.JSONArray;
import org.json.JSONObject;

public class NativePhotoGalleryBridge {

    public static final int REQ_GALLERY_PERMISSION = 9101;
    private static final int MAX_CACHE_ENTRIES = 1500;
    private static final int MAX_SCAN_PER_CALL = 400;
    private static final int MAX_FULL_DIM = 1600;
    private static final String CACHE_FILE_NAME = "photo_sha256_cache.json";

    private final Activity activity;
    private final WebView webView;
    private final BooleanSupplier trustedOriginCheck;
    private final ExecutorService executor = Executors.newSingleThreadExecutor();
    private final LinkedHashMap<String, String> shaCache = new LinkedHashMap<>(256, 0.75f, true);
    private boolean cacheLoaded = false;
    private volatile String pendingPermCallbackId = null;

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
        if (requestCode != REQ_GALLERY_PERMISSION) return false;
        String cbId = pendingPermCallbackId;
        pendingPermCallbackId = null;
        boolean granted = hasGalleryPermission();
        if (cbId != null) {
            deliverCallback(cbId, "{\"granted\":" + (granted ? "true" : "false") + "}");
        }
        return true;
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

package com.jounetsumap.worker;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import androidx.core.content.ContextCompat;

public class LocationBootReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context context, Intent intent) {
        if (context == null || intent == null) return;
        if (!Intent.ACTION_BOOT_COMPLETED.equals(intent.getAction())) return;
        // 停止時刻を過ぎていても、未送信分の送信と終了処理のためにサービスを起動する
        if (!BackgroundLocationService.isMarkedRunning(context)) return;
        if (!BackgroundLocationService.hasFineLocationPermission(context)) return;

        try {
            Intent svcIntent = new Intent(context, BackgroundLocationService.class);
            svcIntent.setAction(BackgroundLocationService.ACTION_SAMPLE_TICK);
            ContextCompat.startForegroundService(context, svcIntent);
        } catch (Exception ignored) {
            // Android 12+ のバックグラウンド起動制限時はアプリ起動時に再開する
        }
    }
}

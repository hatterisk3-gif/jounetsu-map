package com.jounetsumap.worker;

import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;
import java.util.TimeZone;

/** 位置情報記録の自動停止時刻（epoch ms、0 = 指定なし）に関する判定。 */
final class TrackingStopTime {

    static final long NONE = 0L;

    private TrackingStopTime() {}

    static long normalize(double epochMs) {
        if (Double.isNaN(epochMs) || Double.isInfinite(epochMs) || epochMs < 1.0) return NONE;
        return (long) epochMs;
    }

    static boolean isReached(long stopAt, long nowMs) {
        return stopAt > NONE && nowMs >= stopAt;
    }

    static boolean isRecordable(long stopAt, long positionTimeMs) {
        return stopAt <= NONE || positionTimeMs <= stopAt;
    }

    static long capDelay(long delayMs, long stopAt, long nowMs) {
        if (stopAt <= NONE) return delayMs;
        return Math.min(delayMs, Math.max(0L, stopAt - nowMs));
    }

    /** 当日なら「19:00まで記録」、日をまたぐ場合は「12/29 01:30まで記録」。 */
    static String label(long stopAt, long nowMs, TimeZone timeZone) {
        String day = format("yyyyMMdd", stopAt, timeZone);
        String pattern = day.equals(format("yyyyMMdd", nowMs, timeZone)) ? "HH:mm" : "M/d HH:mm";
        return format(pattern, stopAt, timeZone) + "まで記録";
    }

    private static String format(String pattern, long epochMs, TimeZone timeZone) {
        SimpleDateFormat format = new SimpleDateFormat(pattern, Locale.JAPAN);
        format.setTimeZone(timeZone);
        return format.format(new Date(epochMs));
    }
}

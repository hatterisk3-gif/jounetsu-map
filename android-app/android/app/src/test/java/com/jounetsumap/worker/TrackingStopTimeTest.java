package com.jounetsumap.worker;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import java.time.ZonedDateTime;
import java.util.TimeZone;
import org.junit.Test;

public class TrackingStopTimeTest {

    private static final TimeZone JST = TimeZone.getTimeZone("Asia/Tokyo");

    private static long at(String isoLocal) {
        return ZonedDateTime.parse(isoLocal + "+09:00[Asia/Tokyo]").toInstant().toEpochMilli();
    }

    @Test
    public void normalize_treatsInvalidValuesAsNone() {
        assertEquals(0L, TrackingStopTime.normalize(0));
        assertEquals(0L, TrackingStopTime.normalize(-5));
        assertEquals(0L, TrackingStopTime.normalize(Double.NaN));
        assertEquals(0L, TrackingStopTime.normalize(Double.POSITIVE_INFINITY));
        assertEquals(1798452000000L, TrackingStopTime.normalize(1798452000000.0));
    }

    @Test
    public void reachedAndRecordable_atBoundary() {
        assertFalse(TrackingStopTime.isReached(0L, 5000L));
        assertFalse(TrackingStopTime.isReached(1000L, 999L));
        assertTrue(TrackingStopTime.isReached(1000L, 1000L));
        assertTrue(TrackingStopTime.isRecordable(0L, 5000L));
        assertTrue(TrackingStopTime.isRecordable(1000L, 1000L));
        assertFalse(TrackingStopTime.isRecordable(1000L, 1001L));
    }

    @Test
    public void capDelay_neverPassesStopTime() {
        assertEquals(600_000L, TrackingStopTime.capDelay(600_000L, 0L, 1000L));
        assertEquals(600_000L, TrackingStopTime.capDelay(600_000L, 10_000_000L, 1000L));
        assertEquals(5_000L, TrackingStopTime.capDelay(600_000L, 6_000L, 1_000L));
        assertEquals(0L, TrackingStopTime.capDelay(600_000L, 1_000L, 6_000L));
    }

    @Test
    public void label_addsDateOnlyAcrossMidnight() {
        long now = at("2026-12-28T18:30:00");
        assertEquals("19:00まで記録", TrackingStopTime.label(at("2026-12-28T19:00:00"), now, JST));
        assertEquals("12/29 01:30まで記録", TrackingStopTime.label(at("2026-12-29T01:30:00"), now, JST));
    }
}

package cn.tkarehab.gateway;

import org.junit.Test;

import static cn.tkarehab.gateway.SensorPlacement.SHANK;
import static cn.tkarehab.gateway.SensorPlacement.THIGH;
import static org.junit.Assert.*;

public class MountingAxisHintTest {
    private final MountingAxisHint axis = new MountingAxisHint();

    private SensorSample frame(SensorPlacement side, String device, long revision,
                               double az, double x, double y, double z) {
        return new SensorSample(device, device, side, 1, 100, revision,
                0, 0, 0, SoftwareZeroCalibration.NONE, 0, 0, az, x, y, z);
    }

    private String feed(int count, double x, double y) {
        String hint = null;
        for (int i = 0; i < count; i++) hint = axis.inspect(frame(THIGH, "A", 1, 1, x, y, 0));
        return hint;
    }

    @Test public void quietFramesDoNotCountOrExpireHint() {
        assertNull(feed(70, 14.99, 0));
        assertNull(feed(14, -15, 0));
        String hint = feed(1, 15, 0);
        assertNotNull(hint);
        assertEquals(hint, feed(80, 0, 14));
    }

    @Test public void exactSeventyPercentUsesEnergyAcrossAllAxes() {
        // 14 * 30² / (14 * 30² + 30² + 30² + 60²) = 70%.
        assertNull(feed(12, 30, 0));
        assertNull(feed(2, 30, 30));
        assertEquals("佩戴方向提示：主运动轴偏向 Roll/X（70%），建议旋转 90° 使 Y/Pitch 对齐屈伸轴并重新归零",
                axis.inspect(frame(THIGH, "A", 1, 1, 0, 0, 60)));
    }

    @Test public void pitchAndSubthresholdMotionStaySilent() {
        assertNull(feed(60, 0, 30));
        assertNull(feed(60, 30, 20));
    }

    @Test public void rotationClearsOnlyBelowSixtyPercentOfLastSixty() {
        assertNotNull(feed(100, 30, 0));
        assertTrue(feed(24, 0, 30).contains("60%"));
        assertNull(feed(1, 0, 30));
    }

    @Test public void unusableFramesNeverEnterWindow() {
        assertNull(feed(14, 30, 0));
        for (SensorSample bad : new SensorSample[] {
                frame(THIGH, "A", 1, 0, 30, 0, 0),
                frame(THIGH, "A", 1, 1, -1980, 0, 0),
                frame(THIGH, "A", 1, 1, 0, 1980, 0),
                frame(THIGH, "A", 1, 1, 0, 0, -1999),
                frame(THIGH, "A", 1, Double.NaN, 30, 0, 0),
                frame(THIGH, "A", 1, 1, Double.POSITIVE_INFINITY, 0, 0),
                frame(THIGH, "A", 1, 1, 30, Double.NaN, 0)
        }) assertNull(axis.inspect(bad));
        assertNotNull(feed(1, 30, 0));
    }

    @Test public void placementDeviceRevisionAndDisconnectIsolateHistory() {
        SensorSample shank = frame(SHANK, "A", 1, 1, 30, 0, 0);
        assertNull(feed(14, 30, 0));
        assertNull(axis.inspect(shank));
        assertNotNull(feed(1, 30, 0));
        assertNull(axis.inspect(frame(THIGH, "B", 1, 1, 30, 0, 0)));
        assertNull(feed(14, 30, 0));
        assertNull(axis.inspect(frame(THIGH, "A", 2, 1, 30, 0, 0)));
        assertNotNull(feed(15, 30, 0));
        axis.reset(THIGH);
        assertNull(feed(1, 30, 0));
        for (int i = 0; i < 13; i++) assertNull(axis.inspect(shank));
        assertNotNull(axis.inspect(shank));
    }
}

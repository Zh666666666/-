package cn.tkarehab.gateway;

import org.junit.Test;
import static org.junit.Assert.*;

public class StableZeroTest {
    @Test public void invalidRawFrameBlocksEntireSecondThenRestRecovers() {
        for (boolean zero : new boolean[]{true, false}) {
            StableZero window = new StableZero();
            for (int i = 0; i <= 2000; i += 50) {
                window.add(i, 0, 0, 0, 0, 0, zero && i == 1000 ? 0 : 1,
                        0, !zero && i == 1000 ? -1980 : 0, 0);
                if (i == 950) assertNotNull(window.baseline(i));
                if (i >= 1000 && i < 2000) assertNull(window.baseline(i));
            }
            assertNotNull(window.baseline(2000));
        }
    }

    @Test public void meanWrapsAt180AndExpires() {
        for (int period : new int[]{10,20,50,100,200}) {
            StableZero window = new StableZero();
            for (int i = 0; i <= 1000; i += period) {
                window.add(i, 2, 12, i / period % 2 == 0 ? 179.8 : -179.8, 1);
                if (i < 800) assertNull(window.baseline(i));
            }
            SoftwareZeroCalibration zero = window.baseline(1000);
            assertEquals(180, Math.abs(zero.yaw), 0.05);
            assertEquals(0, zero.calibratedPitch(12), 0.001);
            assertNull(window.baseline(1201));
        }
    }

    @Test public void motionGapsAndBadValuesCannotSetZero() {
        for (double speed : new double[]{6, Double.NaN, Double.POSITIVE_INFINITY}) {
            StableZero window = new StableZero();
            for (int i = 0; i <= 1000; i += 50) window.add(i, 0, 0, 0, i == 600 ? speed : 0);
            assertNull(window.baseline(1000));
            for (int i = 1050; i <= 2000; i += 50) window.add(i, 0, 0, 0, 0);
            assertNotNull(window.baseline(2000));
            window.add(2250, 0, 0, 0, 0);
            assertNull(window.baseline(2250));
        }
    }

    @Test public void slowDriftIsNotRest() {
        StableZero window = new StableZero();
        for (int i = 0; i <= 1000; i += 50) window.add(i, 0, i * 0.004, 0, 4);
        assertNull(window.baseline(1000));
    }
}

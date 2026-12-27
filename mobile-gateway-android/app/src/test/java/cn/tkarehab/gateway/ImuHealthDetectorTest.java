package cn.tkarehab.gateway;

import org.junit.Test;

import java.util.EnumSet;

import static cn.tkarehab.gateway.ImuHealthDetector.Code.*;
import static org.junit.Assert.*;

public class ImuHealthDetectorTest {
    static SensorSample frame(long time, double pitch, double gy) {
        return new SensorSample("A", "test", SensorPlacement.THIGH, time, time,
                0, pitch, 0, 0, 0, 1, 0, gy, 0);
    }

    @Test public void corruptAxesRejectBoundaryAndNonFiniteValues() {
        assertTrue(ImuHealthDetector.isCorruptSixAxis(0, 0, 0, 1, 2, 3));
        assertFalse(ImuHealthDetector.isCorruptSixAxis(-15.79, 0, 1, 1979.99, 0, 0));
        for (int i = 0; i < 6; i++) {
            double limit = i < 3 ? 15.8 : 1980;
            for (double bad : new double[]{limit, -limit, Double.NaN, Double.POSITIVE_INFINITY, Double.NEGATIVE_INFINITY}) {
                double[] a = {1, 1, 1, 0, 0, 0};
                a[i] = bad;
                assertTrue(ImuHealthDetector.isCorruptSixAxis(a[0], a[1], a[2], a[3], a[4], a[5]));
            }
        }
    }

    @Test public void missingAccelerationBreaksPoseAndZeroHistory() {
        ImuHealthDetector detector = new ImuHealthDetector();
        StableZero zero = new StableZero();
        for (int i = 0; i < 9; i++) {
            zero.add(i * 100, 0, 0, 0, 0, 0, 1, 0, 0, 0);
            if (i < 4) detector.inspect(frame(i * 100, i * 4, 0));
        }
        assertNotNull(zero.baseline(800));
        zero.add(900, 0, 0, 0, Double.NaN, 0, 1, 0, 0, 0);
        assertNull(zero.baseline(900));
        SensorSample missing = new SensorSample("A", "test", SensorPlacement.THIGH, 4, 400,
                0, 16, 0, Double.NaN, 0, 1, 0, 0, 0);
        assertFalse(missing.hasFiniteAcceleration());
        assertTrue(detector.inspect(missing).isEmpty());
        assertTrue(detector.inspect(frame(500, 20, 0)).isEmpty());
    }

    @Test public void strictZeroAndSignedSaturationAreIndependent() {
        ImuHealthDetector detector = new ImuHealthDetector();
        assertEquals(EnumSet.of(ACCEL_ALL_ZERO, GYRO_NEAR_SATURATION), detector.inspect(
                new SensorSample("A", "test", SensorPlacement.THIGH, 1, 0,
                        0, 0, 0, 0, 0, 0, -1980, 0, 0)));
        assertEquals(EnumSet.of(GYRO_NEAR_SATURATION), detector.inspect(
                new SensorSample("A", "test", SensorPlacement.THIGH, 2, 100,
                        0, 0, 0, 0, .0001, 0, 0, 0, 1980)));
        assertTrue(detector.inspect(frame(200, 0, 1979.99)).isEmpty());
    }

    @Test public void nearZeroNeedsIntermediatePosesAndUsesShortestArc() {
        for (double[] angles : new double[][]{{178,179,-180,-179,-178}, {0,0,0,60,60,60}}) {
            ImuHealthDetector detector = new ImuHealthDetector();
            for (int i = 0; i < angles.length; i++) {
                assertTrue(detector.inspect(frame(i * 100, angles[i], .1)).isEmpty());
            }
        }
        ImuHealthDetector detector = new ImuHealthDetector();
        for (int i = 0; i < 4; i++) assertTrue(detector.inspect(frame(i * 250, i * 4, .1)).isEmpty());
        assertEquals(EnumSet.of(GYRO_ZERO_POSE_MOTION), detector.inspect(frame(1000, 16, .1)));
    }

    @Test public void normalFlexionAndExtensionMatchIntegratedSpeed() {
        ImuHealthDetector detector = new ImuHealthDetector();
        for (int i = 0; i < 100; i++) {
            int phase = i % 12;
            assertTrue(detector.inspect(frame(i * 100, Math.min(phase, 12 - phase) * 15,
                    phase < 6 ? 150 : -150)).isEmpty());
        }
    }

    @Test public void coupledRollAndYawAtPitchNinetyKeepSameOrientation() {
        ImuHealthDetector detector = new ImuHealthDetector();
        for (int i = 0; i < 45; i++) {
            assertTrue(detector.inspect(new SensorSample("A", "test", SensorPlacement.THIGH,
                    i, i * 100, i * 4, 90, i * 4, 0, 0, 1, 0, 0, 0)).isEmpty());
        }
    }

    @Test public void trapezoidsWeightEndpointSpeedsByHalf() {
        // Both six-frame windows integrate to 5 degrees for 20/0 alternating speeds.
        for (int speed : new int[]{20, 21}) {
            ImuHealthDetector detector = new ImuHealthDetector();
            detector.inspect(frame(0, 0, 1));
            for (int i = 0; i <= 6; i++) {
                assertEquals(i == 6 && speed == 20, detector.inspect(
                        frame(3000 + 100 * i, i * 5, i % 2 * speed)).contains(POSE_GYRO_DIVERGENCE));
            }
        }
    }

    @Test public void firstValidStartsGraceThenTwoDistinctPeaksAreRequired() {
        ImuHealthDetector detector = new ImuHealthDetector();
        detector.inspect(frame(0, 0, 1980));
        for (int i = 0; i < 36; i++) {
            assertTrue(detector.inspect(frame(5000 + i * 100, i * 5, 5)).isEmpty());
        }
        assertEquals(EnumSet.of(POSE_GYRO_DIVERGENCE), detector.inspect(frame(8600, 180, 5)));
    }

    @Test public void overlappingWindowsWithOneJumpDoNotConfirm() {
        ImuHealthDetector detector = new ImuHealthDetector();
        detector.inspect(frame(0, 0, 5));
        for (int i = 0; i < 12; i++) {
            assertTrue(detector.inspect(frame(3000 + i * 100, i < 5 ? 0 : 60, 5)).isEmpty());
        }
    }

    @Test public void sixFrameSpanAndGapLimits() {
        for (int period : new int[]{79, 80, 140, 141}) {
            ImuHealthDetector detector = new ImuHealthDetector();
            detector.inspect(frame(0, 0, 1));
            for (int i = 0; i <= 6; i++) {
                assertEquals(i == 6 && (period == 80 || period == 140),
                        detector.inspect(frame(3000 + i * period, i * 6, 1)).contains(POSE_GYRO_DIVERGENCE));
            }
        }
        ImuHealthDetector detector = new ImuHealthDetector();
        detector.inspect(frame(0, 0, 1));
        for (int i = 0; i < 8; i++) {
            assertTrue(detector.inspect(frame(3000 + 100 * i + (i >= 4 ? 101 : 0), i * 6, 1)).isEmpty());
        }
    }

    @Test public void eachIdentityDimensionSeparatesHistory() {
        SoftwareZeroCalibration zero = new SoftwareZeroCalibration(0, 0, 0);
        for (int dimension = 0; dimension < 4; dimension++) {
            ImuHealthDetector detector = new ImuHealthDetector();
            for (int i = 0; i < 8; i++) {
                int changed = i % 2 == 1 ? dimension : -1;
                SensorSample s = new SensorSample(changed == 0 ? "B" : "A", "test",
                        changed == 1 ? SensorPlacement.SHANK : SensorPlacement.THIGH,
                        i, i * 100, changed == 2 ? 1 : 0, 0, i * 5, 0,
                        changed == 3 ? zero : SoftwareZeroCalibration.NONE, 0, 0, 1, 0, 0, 0);
                assertTrue(detector.inspect(s).isEmpty());
            }
            assertTrue(detector.inspect(frame(800, 40, 0)).contains(GYRO_ZERO_POSE_MOTION));
        }
    }
}

package cn.tkarehab.gateway;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

public final class EvidenceEventDetectorTest {
    private static SensorSample sample(long atMs, double ax, double ay, double az, double gx, double gy, double gz) {
        return new SensorSample(
                "BLE-001", "WT901BLE67", SensorPlacement.SHANK, atMs, atMs,
                0, 0, 0, ax, ay, az, gx, gy, gz
        );
    }

    @Test
    public void corruptFramesCannotSupplyOrBridgeImpact() {
        for (SensorSample bad : new SensorSample[]{
                sample(10_200, 0, 0, 0, 0, 0, 0),
                sample(10_200, Double.NaN, 0, 1, 0, 0, 0),
                sample(10_200, -15.94, 0, 1, 600, 0, 0),
                sample(10_200, 3.2, 0, 0, 0, 1997, 0)}) {
            EvidenceEventDetector detector = new EvidenceEventDetector();
            detector.inspect(sample(10_000, 1, 0, 0, 0, 0, 0));
            detector.inspect(sample(10_100, .4, 0, 0, 0, 0, 0));
            assertEquals(0, detector.inspect(bad).length);
            for (int i = 0; i < 3; i++) {
                assertEquals(0, detector.inspect(sample(10_300 + 100 * i, 3.2, 0, 0, 600, 0, 0)).length);
            }
        }
    }

    @Test
    public void missingAxisRetainsGapButRestartsStillness() {
        EvidenceEventDetector detector = new EvidenceEventDetector();
        detector.inspect(sample(1000, 0, 0, 1, 0, 0, 0));
        EvidenceEventDetector.Signal[] gap = detector.inspect(sample(60_000, Double.NaN, 0, 1, 0, 0, 0));
        assertEquals(1, gap.length);
        assertEquals("DATA_GAP", gap[0].type);
        assertEquals(0, detector.inspect(sample(61_000, 0, 0, 1, 0, 0, 0)).length);
    }

    @Test
    public void detectsImpactSequenceAndAppliesCooldown() {
        EvidenceEventDetector detector = new EvidenceEventDetector();
        detector.inspect(sample(10_000, 0, 0, 1, 0, 20, 0));
        detector.inspect(sample(10_400, 0.4, 0, 0, 0, 40, 0));
        EvidenceEventDetector.Signal[] first = detector.inspect(sample(10_800, 3.2, 0, 0, 0, 600, 0));
        EvidenceEventDetector.Signal[] cooldown = detector.inspect(sample(11_000, 3.2, 0, 0, 0, 600, 0));

        assertTrue(first.length >= 1);
        assertEquals("STRONG_MOTION", first[first.length - 1].type);
        assertTrue(first[first.length - 1].requiresAction);
        assertEquals(0, cooldown.length);
    }

    @Test
    public void doesNotTreatNormalFastFlexionAsImpact() {
        EvidenceEventDetector detector = new EvidenceEventDetector();
        detector.inspect(sample(10_000, 0, 0, 1, 0, 100, 0));
        detector.inspect(sample(10_400, 0.9, 0, 0.5, 0, 650, 0));
        EvidenceEventDetector.Signal[] signals = detector.inspect(sample(10_800, 1.2, 0, 0.4, 0, 700, 0));

        assertEquals(0, signals.length);
    }

    @Test
    public void rejectsReversedImpactSequence() {
        EvidenceEventDetector detector = new EvidenceEventDetector();
        detector.inspect(sample(10_000, 3.2, 0, 0, 0, 600, 0));
        detector.inspect(sample(10_400, 0.4, 0, 0, 0, 40, 0));
        EvidenceEventDetector.Signal[] signals = detector.inspect(sample(10_800, 1, 0, 0, 0, 20, 0));

        assertEquals(0, signals.length);
    }

    @Test
    public void detectsLongDataGap() {
        EvidenceEventDetector detector = new EvidenceEventDetector();
        detector.inspect(sample(1_000, 0, 0, 1, 0, 10, 0));
        EvidenceEventDetector.Signal[] signals = detector.inspect(sample(5_001, 0, 0, 1, 0, 10, 0));

        assertEquals("DATA_GAP", signals[0].type);
        assertTrue(!signals[0].requiresAction);
    }

    @Test
    public void detectsOneStillnessEventUntilMovementResetsIt() {
        EvidenceEventDetector detector = new EvidenceEventDetector();
        detector.inspect(sample(1_000, 0, 0, 1, 0, 0, 0));
        EvidenceEventDetector.Signal[] still = detector.inspect(sample(61_000, 0, 0, 1, 0, 0, 0));
        EvidenceEventDetector.Signal[] repeated = detector.inspect(sample(62_000, 0, 0, 1, 0, 0, 0));

        assertTrue(still.length >= 1);
        assertEquals("LONG_STILLNESS", still[still.length - 1].type);
        assertEquals(0, repeated.length);
    }
}

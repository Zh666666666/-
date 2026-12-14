package cn.tkarehab.gateway;

import org.junit.Test;
import static org.junit.Assert.*;

public class GuidedHingeTest {
    private GuidedHinge trial;
    private long now;
    private double mount;

    private void pair(double bend, double sway) {
        trial.add(0, "T", 1, now, 0, 0, 27, 0);
        // ZYX decomposition of Ry(bend) * Rz(mount) for independent lower mounting.
        double b = Math.toRadians(bend), m = Math.toRadians(mount);
        double roll = Math.atan2(Math.sin(b)*Math.sin(m), Math.cos(b));
        double pitch = Math.asin(Math.sin(b)*Math.cos(m));
        double yaw = Math.atan2(Math.sin(m), Math.cos(b)*Math.cos(m));
        trial.add(1, "S", 1, now+3, Math.toDegrees(roll) + sway, Math.toDegrees(pitch), Math.toDegrees(yaw), 0);
        now += 50;
    }

    private void start(double rotation) {
        now = 0;
        mount = rotation;
        trial = new GuidedHinge(now);
        for (int i=0; i<20; i++) pair(0,0);
        assertEquals(GuidedHinge.Stage.FIRST, trial.stage());
    }

    private void bend(boolean sideways) {
        for (int i=0; i<=32; i++) {
            double value = 3 * Math.min(i,32-i);
            pair(sideways ? 0 : value, sideways ? value : 0);
        }
    }

    @Test public void previewRequiresConfirmationAndTracksPastPitchFold() {
        for (int rotation=-177; rotation<180; rotation+=3) {
            start(rotation);
            bend(false);
            assertEquals(GuidedHinge.Stage.SECOND, trial.stage());
            bend(false);
            assertEquals(GuidedHinge.Stage.CONFIRM, trial.stage());
            assertNull(trial.angle());
            trial.confirm(now);
            for (int i=0; i<=120; i+=3) {
                pair(i,0);
                assertEquals(i, trial.angle(), 0.0001);
            }
            trial.tick(now+300);
            assertNull(trial.angle());
        }
    }

    @Test public void rejectDifferentAxesAndRebinding() {
        start(0);
        bend(false);
        bend(true);
        assertEquals(GuidedHinge.Stage.FAILED, trial.stage());
        start(0);
        trial.add(0, "T", 2, now, 0,0,0,0);
        assertEquals(GuidedHinge.Stage.FAILED, trial.stage());
        start(0);
        trial.add(1, "new", 1, now, 0,0,0,0);
        assertEquals(GuidedHinge.Stage.FAILED, trial.stage());
    }

    @Test public void staleOrOffAxisCannotKeepPreviewAlive() {
        start(0);
        bend(false);
        bend(false);
        trial.confirm(now+300);
        assertNull(trial.angle());
        start(0);
        bend(false);
        bend(false);
        trial.confirm(now);
        pair(0,25);
        assertEquals(GuidedHinge.Stage.FAILED, trial.stage());
    }
}

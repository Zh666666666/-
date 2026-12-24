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

    @Test public void shortOrIncompleteBendsCannotAdvanceEitherStage() {
        start(0);
        for (GuidedHinge.Stage stage : new GuidedHinge.Stage[] {
                GuidedHinge.Stage.FIRST, GuidedHinge.Stage.SECOND }) {
            for (int i = 0; i <= 40; i++) {
                pair(0.5 * Math.min(i, 40 - i), 0);
                assertEquals(stage, trial.stage());
            }
            // Reach 30 degrees but stop the return at 10 degrees.
            for (int i = 0; i <= 50; i++) {
                pair(Math.min(i, 60 - i), 0);
                assertEquals(stage, trial.stage());
            }
            assertFalse(trial.ready());
            for (int i = 9; i >= 0; i--) pair(i, 0);
            assertEquals(stage == GuidedHinge.Stage.FIRST
                    ? GuidedHinge.Stage.SECOND : GuidedHinge.Stage.CONFIRM, trial.stage());
        }
    }

    @Test public void repeatedSwayDominatedBendsCanMisreadPureSwayAfterConfirmation() {
        start(0);
        for (int cycle = 0; cycle < 2; cycle++) {
            // Both attempts follow the same wrong axis, peaking at 4 degrees
            // of flexion and 20 degrees of sway.
            for (int i = 0; i <= 40; i++) {
                double sway = Math.min(i, 40 - i);
                pair(sway / 5, sway);
            }
            assertEquals(cycle == 0 ? GuidedHinge.Stage.SECOND : GuidedHinge.Stage.CONFIRM,
                    trial.stage());
        }
        assertTrue(trial.ready());
        assertNull(trial.angle());
        trial.confirm(now);
        assertEquals(GuidedHinge.Stage.PREVIEW, trial.stage());
        for (int sway = 0; sway <= 45; sway++) pair(0, sway);
        assertNotNull(trial.angle());
        assertEquals(44.2, trial.angle(), 0.2);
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

    private void movingPair(double common, double bend, int delay, double speed) {
        // Rotate the body first, retaining the fixed 27-degree thigh mount.
        double b = Math.toRadians(common), m = Math.toRadians(27);
        trial.add(0, "T", 1, now,
                Math.toDegrees(Math.atan2(Math.sin(b)*Math.sin(m), Math.cos(b))),
                Math.toDegrees(Math.asin(Math.sin(b)*Math.cos(m))),
                Math.toDegrees(Math.atan2(Math.sin(m), Math.cos(b)*Math.cos(m))), speed);
        trial.add(1, "S", 1, now + delay, 0, common + speed * delay / 1000 + bend, 0, speed);
        now += 100;
    }

    @Test public void slowBendsWithAlternatingDelay() {
        start(0);
        for (int cycle = 0; cycle < 2; cycle++) {
            for (int i = 0; i <= 100; i++) movingPair(0, Math.min(i,100-i)*0.5, i%2==0 ? 5 : 45, 0);
        }
        assertTrue(trial.ready());
        trial.confirm(now);
        for (int i = 0; i <= 50; i++) {
            movingPair(0, i*0.5, 40, 0);
            assertEquals(i*0.5, trial.angle(), 0.01);
        }
    }

    @Test public void commonRotationCannotShowFalseFlexionDuringSkew() {
        start(0);
        bend(false);
        bend(false);
        trial.confirm(now);
        movingPair(0, 0, 45, 120);
        assertTrue(trial.waiting());
        assertNull(trial.angle());
        movingPair(12, 0, 3, 120);
        assertEquals(0.36, trial.angle(), 0.01);
        for (int i = 0; i < 4; i++) movingPair(24+i*12, 0, 45, 120);
        assertEquals(GuidedHinge.Fault.SYNC, trial.fault());
        assertNull(trial.angle());
    }

    @Test public void confirmationRequiresReturnAndSynchronization() {
        start(0);
        bend(false);
        bend(false);
        pair(12,0);
        assertFalse(trial.ready());
        trial.confirm(now);
        assertNull(trial.angle());
        pair(0,0);
        movingPair(0,0,70,0);
        assertFalse(trial.ready());
        trial.confirm(now);
        assertNull(trial.angle());
    }

    @Test public void gradualTransverseSlipStopsUntilNewTrial() {
        start(0);
        bend(false);
        bend(false);
        trial.confirm(now);
        for (int i = 0; i <= 24; i++) pair(0,i*0.5);
        pair(0,0);
        assertEquals(GuidedHinge.Fault.AXIS, trial.fault());
        assertNull(trial.angle());
    }

    private void preview(double rotation) {
        start(rotation);
        bend(false);
        bend(false);
        trial.confirm(now);
        assertEquals(GuidedHinge.Stage.PREVIEW, trial.stage());
    }

    @Test public void sameAxisOffsetNeedsIndependentReturnConfirmation() {
        for (int rotation = -177; rotation < 180; rotation += 3) {
            preview(rotation);
            for (int i = 0; i <= 40; i++) pair(i*0.2,0);
            // A real 8 degree hold and an 8 degree strap shift have identical orientations.
            for (int i = 0; i < 40; i++) pair(8,0);
            assertEquals(8, trial.angle(), 0.001);
            trial.checkStart(now);
            assertNull(trial.angle());
            for (int i = 0; i < 20; i++) pair(8,0);
            assertEquals(GuidedHinge.Fault.BASELINE, trial.fault());
            pair(0,0);
            assertNull(trial.angle());
        }
    }

    @Test public void successfulRecheckDoesNotMoveZero() {
        preview(60);
        trial.checkStart(now);
        for (int i = 0; i < 20; i++) pair(2 + i%2*0.1,0);
        assertTrue(trial.recentlyChecked(now));
        pair(12,0);
        assertEquals(12, trial.angle(), 0.001);
        trial.checkStart(now);
        for (int i = 0; i < 20; i++) pair(-4.5,0);
        assertEquals(GuidedHinge.Fault.BASELINE, trial.fault());
    }

    @Test public void recheckRejectsInterruptedOrUnstableWindows() {
        preview(0);
        trial.checkStart(now);
        for (int i = 0; i < 13; i++) pair(0,0);
        pair(5,0);
        for (int i = 0; i < 10; i++) pair(0,0);
        assertNull(trial.angle());
        trial.tick(now + 300);
        assertEquals(GuidedHinge.Fault.SYNC, trial.fault());
        preview(0);
        trial.checkStart(now);
        for (int i = 0; i < 170; i++) pair(i%2,0);
        assertEquals(GuidedHinge.Fault.UNSTEADY, trial.fault());
    }

    @Test public void singleSurvivingStreamExpiresPreviewWithoutUiTimer() {
        for (int side = 0; side <= 1; side++) {
            preview(0);
            pair(12,0);
            for (int i = 0; i < 8; i++) {
                trial.add(side, side == 0 ? "T" : "S", 1, now, 0,0,0,0);
                now += 50;
            }
            assertEquals(GuidedHinge.Fault.SYNC, trial.fault());
            pair(0,0);
            assertNull(trial.angle());
        }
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

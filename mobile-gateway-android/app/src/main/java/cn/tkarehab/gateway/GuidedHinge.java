package cn.tkarehab.gateway;

// Local trial only. The wearer, not the IMU, identifies the two calibration bends.
final class GuidedHinge {
    enum Stage { REST, FIRST, SECOND, CONFIRM, PREVIEW, CHECKING, FAILED }
    enum Fault { CONNECTION, TIMEOUT, SYNC, AXIS, TOO_FAST, BASELINE, UNSTEADY }
    private long checkStarted, verifiedAt = -1;
    private double[] checkPose;
    private double maxDeviation;
    private Fault fault;
    private boolean waiting;
    private final double[][] previous = new double[2][];
    private Stage stage = Stage.REST;
    private final String[] devices = new String[2];
    private final long[] times = {-1, -1};
    private final double[][] pending = new double[2][];
    private final double[] speeds = new double[2];
    private long revision = -1, lastPair = -1, restSince = -1, departed = -1;
    private final long started;
    private double[] origin, firstAxis, peakAxis;
    private double peak, angle;

    GuidedHinge(long now) { started = now; }
    synchronized Stage stage() { return stage; }
    synchronized Double angle() { return stage == Stage.PREVIEW && !waiting ? angle : null; }
    synchronized boolean waiting() { return waiting; }
    synchronized boolean ready() { return stage == Stage.CONFIRM && !waiting && Math.abs(angle) <= 4; }
    synchronized Fault fault() { return fault; }
    synchronized boolean recentlyChecked(long now) {
        return stage == Stage.PREVIEW && verifiedAt >= 0 && now - verifiedAt < 2500;
    }

    // Only the wearer can establish that the leg has returned to its original posture.
    synchronized void checkStart(long now) {
        tick(now);
        if (stage != Stage.PREVIEW || waiting) return;
        stage = Stage.CHECKING;
        checkStarted = now;
        restSince = -1;
        pending[0] = pending[1] = null;
    }
    synchronized void fail() { stop(Fault.CONNECTION); }
    private void stop(Fault reason) {
        if (stage != Stage.FAILED) fault = reason;
        stage = Stage.FAILED;
    }
    synchronized void tick(long now) {
        if (now - started > 120000) stop(Fault.TIMEOUT);
        else if (now - (lastPair < 0 ? started : lastPair) > (lastPair < 0 ? 3000 : 250)) stop(Fault.SYNC);
        else if (stage == Stage.CHECKING && now - checkStarted > 8000) stop(Fault.UNSTEADY);
    }
    synchronized void confirm(long now) {
        tick(now);
        if (ready()) stage = Stage.PREVIEW;
    }

    synchronized void add(int side, String device, long version, long at,
                          double roll, double pitch, double yaw, double speed) {
        // A surviving stream must also expire a stale peer if the UI timer is delayed.
        tick(at);
        if (stage == Stage.FAILED) return;
        int other = 1 - side;
        if (at < started || version < 0 || (revision >= 0 && revision != version)
                || device == null || device.isEmpty() || device.equals(devices[other])
                || (devices[side] != null && !device.equals(devices[side]))
                || at <= times[side] || !(speed >= 0 && Double.isFinite(speed))
                || !(Math.abs(roll) <= 180 && Math.abs(pitch) <= 180 && Math.abs(yaw) <= 180)) {
            fail();
            return;
        }
        revision = version;
        devices[side] = device;
        pending[side] = MotionWindow.orientation(roll, pitch, yaw);
        double observed = previous[side] == null ? 0 :
                degrees(relative(previous[side], pending[side])) * 1000 / (at - times[side]);
        previous[side] = pending[side];
        times[side] = at;
        speeds[side] = Math.max(speed, observed);
        if (pending[other] == null) return;
        long now = Math.max(at, times[other]);
        // A common rotation can look like flexion when the two captures are staggered.
        long skew = Math.abs(at - times[other]);
        int earlier = at < times[other] ? side : other;
        if (skew > 60 || skew * Math.max(speeds[0], speeds[1]) > 2000) {
            pending[earlier] = null;
            waiting = true;
            restSince = -1;
            return;
        }
        waiting = false;
        lastPair = now;
        double[] pose = relative(pending[0], pending[1]);
        pending[0] = pending[1] = null;
        if (stage == Stage.REST) {
            if (speeds[0] > 5 || speeds[1] > 5) { restSince = -1; return; }
            if (restSince < 0 || degrees(relative(origin, pose)) > 2) {
                restSince = now;
                origin = pose;
            } else if (now - restSince >= 800) stage = Stage.FIRST;
            return;
        }
        double[] q = relative(origin, pose);
        double size = degrees(q);
        if (size > 150) { stop(Fault.AXIS); return; }
        if (stage == Stage.CHECKING) {
            if (Math.min(times[0], times[1]) < checkStarted || speeds[0] > 5 || speeds[1] > 5) {
                restSince = -1;
                return;
            }
            if (restSince < 0 || degrees(relative(checkPose, pose)) > 2) {
                restSince = now;
                checkPose = pose;
                maxDeviation = size;
                return;
            }
            maxDeviation = Math.max(maxDeviation, size);
            if (now - restSince < 800) return;
            if (maxDeviation > 4) {
                stop(Fault.BASELINE);
                return;
            }
            // Verify, never rebase: keep the original zero and learned axis.
            verifiedAt = now;
            stage = Stage.PREVIEW;
        }
        if (stage == Stage.CONFIRM || stage == Stage.PREVIEW) {
            double along = dot(q, firstAxis);
            double residual = Math.sqrt(Math.max(0, dot(q,q) - along*along));
            angle = Math.toDegrees(2*Math.atan2(along, q[3]));
            if (residual > Math.sin(Math.toRadians(5)) || angle < -5) stop(Fault.AXIS);
            return;
        }
        if (size > 4) {
            if (departed < 0) departed = now;
            if (size >= 15) {
                double[] axis = unit(q);
                if ((firstAxis != null && dot(firstAxis, axis) < Math.cos(Math.toRadians(5)))
                        || (peakAxis != null && dot(peakAxis, axis) < Math.cos(Math.toRadians(8)))) {
                    stop(Fault.AXIS);
                    return;
                }
                if (size > peak) { peak = size; peakAxis = axis; }
            }
            return;
        }
        if (peak >= 15) {
            if (now - departed < 600) { stop(Fault.TOO_FAST); return; }
            if (firstAxis == null) {
                firstAxis = peakAxis;
                stage = Stage.SECOND;
            } else {
                for (int i = 0; i < 3; i++) firstAxis[i] += peakAxis[i];
                firstAxis = unit(firstAxis);
                angle = Math.toDegrees(2*Math.atan2(dot(q, firstAxis), q[3]));
                stage = Stage.CONFIRM;
            }
        }
        departed = -1;
        peak = 0;
        peakAxis = null;
    }

    private static double dot(double[] a, double[] b) {
        return a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
    }
    private static double[] unit(double[] v) {
        double n = Math.sqrt(dot(v,v));
        return new double[]{v[0]/n, v[1]/n, v[2]/n};
    }
    private static double degrees(double[] q) {
        return Math.toDegrees(2*Math.atan2(Math.sqrt(dot(q,q)), q[3]));
    }
    // Inverse(a) * b, choosing the shorter quaternion arc across Euler wraps.
    private static double[] relative(double[] a, double[] b) {
        double w = a[3]*b[3] + dot(a,b);
        double s = w < 0 ? -1 : 1;
        return new double[]{
            s*(a[3]*b[0]-a[0]*b[3]-a[1]*b[2]+a[2]*b[1]),
            s*(a[3]*b[1]-a[1]*b[3]-a[2]*b[0]+a[0]*b[2]),
            s*(a[3]*b[2]-a[2]*b[3]-a[0]*b[1]+a[1]*b[0]), Math.abs(w)};
    }
}

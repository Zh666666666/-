package cn.tkarehab.gateway;

// Owned by one capture generation. Old queued writes keep their own window.
final class MotionWindow {
    private final boolean keyed;
    private MotionShadow shadow;
    private final String[] devices = new String[2];
    private final long[] times = new long[2];
    private final double[] pitches = new double[2];
    private final double[][] poses = new double[2][];
    private long revision = -1;
    private Double diagnosticAngle;

    MotionWindow(boolean keyed) {
        this.keyed = keyed;
        shadow = new MotionShadow(keyed);
    }

    Double diagnosticAngle() { return diagnosticAngle; }

    KneeAngleCalculator.Result accept(boolean thigh, String device, long version, long time,
                                      double pitch, double rollRaw, double pitchRaw, double yawRaw) {
        diagnosticAngle = null;
        int side = thigh ? 0 : 1;
        int peer = 1 - side;
        if (device == null || device.isEmpty() || version < revision) return null;
        if (version != revision || (devices[side] != null && !device.equals(devices[side]))) {
            revision = version;
            devices[0] = devices[1] = null;
            poses[0] = poses[1] = null;
            shadow = new MotionShadow(keyed);
        }
        if (device.equals(devices[peer]) || (devices[side] != null && time <= times[side])) return null;
        if (devices[side] != null && time - times[side] > 200) {
            // Do not silently re-zero a bent leg after missing data.
            shadow = new MotionShadow(false);
        }
        devices[side] = device;
        times[side] = time;
        pitches[side] = pitch;
        if (keyed) poses[side] = orientation(rollRaw, pitchRaw, yawRaw);
        if (devices[peer] == null) return null;
        KneeAngleCalculator.Result result = KneeAngleCalculator.calculate(times[0], pitches[0], times[1], pitches[1]);
        if (keyed && result != null && poses[peer] != null) {
            diagnosticAngle = shadow.angle(poses[0], poses[1]);
            poses[0] = poses[1] = null;
        }
        return result;
    }

    // Raw ZYX Euler angles in degrees, before per-axis software zeroing.
    private static double[] orientation(double roll, double pitch, double yaw) {
        double x = Math.toRadians(roll)/2, y = Math.toRadians(pitch)/2, z = Math.toRadians(yaw)/2;
        double cx = Math.cos(x), cy = Math.cos(y), cz = Math.cos(z);
        double sx = Math.sin(x), sy = Math.sin(y), sz = Math.sin(z);
        return new double[]{sx*cy*cz - cx*sy*sz, cx*sy*cz + sx*cy*sz,
                cx*cy*sz - sx*sy*cz, cx*cy*cz + sx*sy*sz};
    }
}

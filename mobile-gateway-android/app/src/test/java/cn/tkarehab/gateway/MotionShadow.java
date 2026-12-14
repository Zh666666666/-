package cn.tkarehab.gateway;

// JVM replay only: the release app cannot use these estimates as patient data.
final class MotionShadow {
    static final class Clock {
        private final int period;
        private final int startupLag;
        private long first, last, count;
        private boolean failed;

        Clock(int period, Integer lag) {
            if (period < 10 || period > 100) throw new IllegalArgumentException("period");
            this.period = period;
            failed = lag == null || lag < 0 || lag > 110;
            startupLag = failed ? 0 : lag;
        }

        Long correct(long stamp) {
            if (failed) return null;
            stamp -= startupLag;
            if (count == 0) first = stamp;
            long elapsed = count == 0 ? period : stamp - last;
            if (stamp < 0 || elapsed * 2 <= period || elapsed * 2 >= 3 * period
                    || Math.abs(first + count * period - stamp) > 120) {
                failed = true;
                return null;
            }
            if (count < 12) first = Math.min(first, stamp - count * period);
            last = stamp;
            return Math.min(stamp, first + count++ * period);
        }
    }

    private Double origin;
    private boolean failed;

    MotionShadow(boolean keyed) {
        failed = !keyed;
    }

    // Inverse thigh times shank, components in XYZW order.
    Double angle(double[] a, double[] b) {
        if (failed) return null;
        for (double[] q : new double[][]{a, b}) {
            double norm = 0;
            for (double v : q) norm += v*v;
            if (q.length != 4 || !(Math.abs(norm - 1) < 0.001)) {
                failed = true;
                return null;
            }
        }
        double x = a[3]*b[0] - a[0]*b[3] - a[1]*b[2] + a[2]*b[1];
        double y = a[3]*b[1] - a[1]*b[3] - a[2]*b[0] + a[0]*b[2];
        double z = a[3]*b[2] - a[2]*b[3] - a[0]*b[1] + a[1]*b[0];
        double w = a[3]*b[3] + a[0]*b[0] + a[1]*b[1] + a[2]*b[2];
        double norm = x*x + y*y + z*z + w*w;
        if (Math.abs(2*(y*z - w*x)/norm) > Math.sin(Math.toRadians(10))) {
            failed = true;
            return null;
        }
        double angle = Math.toDegrees(Math.atan2(2*(x*z + w*y), norm - 2*(x*x+y*y)));
        if (origin == null) origin = angle;
        return (angle - origin + 540) % 360 - 180;
    }
}

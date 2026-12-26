package cn.tkarehab.gateway;

/** Offline comparison only. Requires two independently labelled calibration bends. */
final class CalibratedHinge {
    private static final class Rotation {
        final double w, x, y, z;

        Rotation(double w, double x, double y, double z) {
            double norm = Math.sqrt(w*w + x*x + y*y + z*z);
            if (!(norm > 0) || !Double.isFinite(norm)) throw new IllegalArgumentException("Invalid rotation");
            this.w = w / norm;
            this.x = x / norm;
            this.y = y / norm;
            this.z = z / norm;
        }

        Rotation inverse() { return new Rotation(w, -x, -y, -z); }

        Rotation times(Rotation b) {
            return new Rotation(w*b.w - x*b.x - y*b.y - z*b.z,
                    w*b.x + x*b.w + y*b.z - z*b.y,
                    w*b.y - x*b.z + y*b.w + z*b.x,
                    w*b.z + x*b.y - y*b.x + z*b.w);
        }

        static Rotation pose(double[] angles) {
            double r = Math.toRadians(angles[0]) / 2;
            double p = Math.toRadians(angles[1]) / 2;
            double h = Math.toRadians(angles[2]) / 2;
            return new Rotation(Math.cos(h), 0, 0, Math.sin(h))
                    .times(new Rotation(Math.cos(p), 0, Math.sin(p), 0))
                    .times(new Rotation(Math.cos(r), Math.sin(r), 0, 0));
        }

        double magnitude() {
            return Math.toDegrees(2 * Math.atan2(Math.sqrt(x*x + y*y + z*z), Math.abs(w)));
        }

        Rotation axis() {
            if (magnitude() < 15 || magnitude() > 120) throw new IllegalArgumentException("Invalid bend");
            return w < 0 ? new Rotation(0, -x, -y, -z) : new Rotation(0, x, y, z);
        }

        double dot(Rotation b) { return x*b.x + y*b.y + z*b.z; }
    }

    private final Rotation inverseRest;
    private final Rotation axis;

    private static Rotation relative(double[] thigh, double[] shank) {
        return Rotation.pose(thigh).inverse().times(Rotation.pose(shank));
    }

    CalibratedHinge(double[][][] poses) {
        if (poses.length != 4) throw new IllegalArgumentException("Missing calibration");
        Rotation[] q = new Rotation[4];
        for (int i = 0; i < 4; i++) q[i] = relative(poses[i][0], poses[i][1]);
        inverseRest = q[0].inverse();
        if (inverseRest.times(q[2]).magnitude() > 1) throw new IllegalArgumentException("Missing return");
        Rotation first = inverseRest.times(q[1]).axis();
        Rotation second = inverseRest.times(q[3]).axis();
        if (first.dot(second) < Math.cos(Math.toRadians(5))) throw new IllegalArgumentException("Axis mismatch");
        axis = new Rotation(0, first.x + second.x, first.y + second.y, first.z + second.z);
    }

    Double measure(double[] thigh, long thighMs, double[] shank, long shankMs) {
        if (thigh == null || shank == null || thighMs < 0 || shankMs < 0
                || Math.abs(thighMs - shankMs) > 200) return null;
        Rotation delta = inverseRest.times(relative(thigh, shank));
        double along = axis.dot(delta);
        if (Math.hypot(along, delta.w) < 1e-6) return null;
        return (Math.toDegrees(2 * Math.atan2(along, delta.w)) + 540) % 360 - 180;
    }
}

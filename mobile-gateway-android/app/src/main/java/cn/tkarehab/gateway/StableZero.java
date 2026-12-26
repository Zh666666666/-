package cn.tkarehab.gateway;

import java.util.ArrayDeque;

// Relative baseline only. Stillness cannot establish anatomical extension.
final class StableZero {
    private static final class Reading {
        final long at;
        final double[] angles;
        Reading(long at, double... angles) {
            this.at = at;
            this.angles = angles;
        }
    }
    private final ArrayDeque<Reading> history = new ArrayDeque<>();
    private long blockedUntil;
    private long last() { return history.getLast().at; }

    void add(long at, double roll, double pitch, double yaw, double ax, double ay, double az,
             double gx, double gy, double gz) {
        if (ImuHealthDetector.allZero(ax, ay, az) || ImuHealthDetector.saturated(gx)
                || ImuHealthDetector.saturated(gy) || ImuHealthDetector.saturated(gz)) {
            history.clear();
            blockedUntil = at + 1000;
            return;
        }
        add(at, roll, pitch, yaw, Math.sqrt(gx * gx + gy * gy + gz * gz));
    }

    void add(long at, double roll, double pitch, double yaw, double speed) {
        if (!(Math.abs(roll) <= 180 && Math.abs(pitch) <= 180 && Math.abs(yaw) <= 180
                && speed >= 0 && speed <= 5)) {
            history.clear();
            return;
        }
        if (!history.isEmpty() && (at <= last() || at - last() > 200)) history.clear();
        while (!history.isEmpty() && at - history.getFirst().at > 1000) history.removeFirst();
        history.addLast(new Reading(at, roll, pitch, yaw));
    }

    SoftwareZeroCalibration baseline(long now) {
        if (now < blockedUntil || history.size() < 5 || now < last() || now - last() > 200
                || last() - history.getFirst().at < 800) return null;
        double[] mean = new double[3];
        for (int i = 0; i < 3; i++) {
            double origin = history.getFirst().angles[i];
            double low = 0, high = 0, sum = 0;
            for (Reading reading : history) {
                double delta = SoftwareZeroCalibration.normalizeDegrees(reading.angles[i] - origin);
                low = Math.min(low, delta);
                high = Math.max(high, delta);
                sum += delta;
            }
            if (high - low > 2) return null;
            mean[i] = SoftwareZeroCalibration.normalizeDegrees(origin + sum / history.size());
        }
        return new SoftwareZeroCalibration(mean[0], mean[1], mean[2]);
    }
}

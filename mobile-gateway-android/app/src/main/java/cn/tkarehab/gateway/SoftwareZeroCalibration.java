package cn.tkarehab.gateway;

import java.util.Locale;

final class SoftwareZeroCalibration {
    static final SoftwareZeroCalibration NONE = new SoftwareZeroCalibration(0, 0, 0, false);

    final double roll;
    final double pitch;
    final double yaw;
    final boolean calibrated;
    final String generation;

    SoftwareZeroCalibration(double roll, double pitch, double yaw) {
        this(roll, pitch, yaw, true);
    }

    private SoftwareZeroCalibration(double roll, double pitch, double yaw, boolean calibrated) {
        this(roll, pitch, yaw, calibrated, calibrated ? java.util.UUID.randomUUID().toString() : "raw");
    }

    private SoftwareZeroCalibration(double roll, double pitch, double yaw, boolean calibrated, String generation) {
        this.generation = generation;
        this.roll = roll;
        this.pitch = pitch;
        this.yaw = yaw;
        this.calibrated = calibrated;
    }

    double calibratedRoll(double rawRoll) {
        return calibrated ? normalizeDegrees(rawRoll - roll) : rawRoll;
    }

    double calibratedPitch(double rawPitch) {
        return calibrated ? normalizeDegrees(rawPitch - pitch) : rawPitch;
    }

    double calibratedYaw(double rawYaw) {
        return calibrated ? normalizeDegrees(rawYaw - yaw) : rawYaw;
    }

    String encode() {
        return String.format(Locale.US, "%.9f,%.9f,%.9f,%s", roll, pitch, yaw, generation);
    }

    static SoftwareZeroCalibration decode(String encoded) {
        if (encoded == null || encoded.trim().isEmpty()) {
            return NONE;
        }
        try {
            String[] values = encoded.split(",", -1);
            if (values.length != 3 && values.length != 4) {
                return NONE;
            }
            double x = Double.parseDouble(values[0]), y = Double.parseDouble(values[1]), z = Double.parseDouble(values[2]);
            if (!(Math.abs(x) <= 180 && Math.abs(y) <= 180 && Math.abs(z) <= 180)) return NONE;
            String key = values.length == 3 ? "legacy" : values[3];
            if (!key.equals("legacy")) key = java.util.UUID.fromString(key).toString();
            return new SoftwareZeroCalibration(x, y, z, true, key);
        } catch (RuntimeException ignored) {
            return NONE;
        }
    }

    static double normalizeDegrees(double value) {
        double normalized = value % 360.0d;
        if (normalized > 180.0d) {
            normalized -= 360.0d;
        } else if (normalized < -180.0d) {
            normalized += 360.0d;
        }
        return normalized;
    }
}

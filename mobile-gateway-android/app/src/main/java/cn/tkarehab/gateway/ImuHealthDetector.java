package cn.tkarehab.gateway;

import java.util.ArrayDeque;
import java.util.EnumSet;
import java.util.HashMap;
import java.util.Map;

// One instance per evidence session. Feed in capture order, before persistence sampling.
final class ImuHealthDetector {
    enum Code {
        ACCEL_ALL_ZERO("加速度全零", "三轴加速度同时为零"),
        GYRO_NEAR_SATURATION("陀螺仪接近饱和", "单轴角速度绝对值达到或超过 1980°/秒"),
        GYRO_ZERO_POSE_MOTION("陀螺仪近零但姿态变化", "各轴角速度不超过 0.1°/秒，姿态连续变化至少 12°"),
        POSE_GYRO_DIVERGENCE("姿态与陀螺积分背离", "两个不同峰值的六帧窗口中，姿态变化均至少 25° 且超出角速度积分至少 20°");

        final String title;
        final String evidence;

        Code(String title, String evidence) {
            this.title = title;
            this.evidence = evidence;
        }
    }

    private record StreamKey(SensorPlacement placement, String device, long revision, String generation) {}
    private final Map<StreamKey, Stream> streams = new HashMap<>();

    static boolean isCorruptSixAxis(SensorSample s) {
        return isCorruptSixAxis(s.ax, s.ay, s.az, s.gx, s.gy, s.gz);
    }

    static boolean isCorruptSixAxis(double ax, double ay, double az, double gx, double gy, double gz) {
        // Negating the valid range also rejects NaN and either infinity.
        return allZero(ax, ay, az)
                || !(Math.abs(ax) < 15.8 && Math.abs(ay) < 15.8 && Math.abs(az) < 15.8
                && Math.abs(gx) < 1980 && Math.abs(gy) < 1980 && Math.abs(gz) < 1980);
    }

    static boolean allZero(double ax, double ay, double az) {
        return ax == 0 && ay == 0 && az == 0;
    }

    static boolean saturated(double value) {
        return Double.isFinite(value) && Math.abs(value) >= 1980;
    }

    EnumSet<Code> inspect(SensorSample s) {
        StreamKey key = new StreamKey(s.placement, s.gatewayDeviceId, s.placementRevision, s.softwareZero.generation);
        return streams.computeIfAbsent(key, ignored -> new Stream()).inspect(s);
    }

    private static final double RAD = Math.PI / 180;

    private static final class Point {
        final long time;
        final double x, y, z, w, speed;

        Point(SensorSample s) {
            time = s.recordedAtMs;
            speed = Math.hypot(Math.hypot(s.gx, s.gy), s.gz);
            // ZYX, matching THREE.Quaternion.setFromEuler in src/lib/imu-health.ts.
            double a = s.rawRoll * RAD / 2, b = s.rawPitch * RAD / 2, c = s.rawYaw * RAD / 2;
            double ca = Math.cos(a), cb = Math.cos(b), cc = Math.cos(c);
            double sa = Math.sin(a), sb = Math.sin(b), sc = Math.sin(c);
            x = sa * cb * cc - ca * sb * sc;
            y = ca * sb * cc + sa * cb * sc;
            z = ca * cb * sc - sa * sb * cc;
            w = ca * cb * cc + sa * sb * sc;
        }

        double angle(Point p) {
            double dot = x * p.x + y * p.y + z * p.z + w * p.w;
            return 2 * Math.acos(Math.min(1, Math.abs(dot)));
        }
    }

    private static final class Stream {
        final ArrayDeque<Point> window = new ArrayDeque<>();
        final ArrayDeque<Point> quiet = new ArrayDeque<>();
        Long firstValid, firstPeak;

        EnumSet<Code> inspect(SensorSample s) {
            EnumSet<Code> codes = EnumSet.noneOf(Code.class);
            if (allZero(s.ax, s.ay, s.az)) codes.add(Code.ACCEL_ALL_ZERO);
            if (saturated(s.gx) || saturated(s.gy) || saturated(s.gz)) codes.add(Code.GYRO_NEAR_SATURATION);
            if (!Double.isFinite(s.rawRoll) || !Double.isFinite(s.rawPitch) || !Double.isFinite(s.rawYaw)
                    || isCorruptSixAxis(s)) {
                window.clear();
                quiet.clear();
                return codes;
            }
            Point point = new Point(s);
            if (firstValid == null) firstValid = point.time;
            if (point.time - firstValid >= 3000 && diverges(point)) codes.add(Code.POSE_GYRO_DIVERGENCE);
            if (Math.abs(s.gx) > .1 || Math.abs(s.gy) > .1 || Math.abs(s.gz) > .1) {
                quiet.clear();
            } else if (movingWhileQuiet(point)) {
                codes.add(Code.GYRO_ZERO_POSE_MOTION);
            }
            return codes;
        }

        private boolean movingWhileQuiet(Point end) {
            append(quiet, end, 250);
            while (end.time - quiet.getFirst().time > 1000) quiet.removeFirst();
            Point start = quiet.getFirst();
            if (quiet.size() < 5 || start.angle(end) < 12 * RAD) return false;
            double previous = 0;
            int steps = 0;
            for (Point p : quiet) {
                double distance = start.angle(p);
                if (distance >= previous + 2 * RAD && end.angle(p) >= 2 * RAD) {
                    previous = distance;
                    if (++steps == 2) return true;
                }
            }
            return false;
        }

        private boolean diverges(Point end) {
            append(window, end, 200);
            if (window.size() > 6) window.removeFirst();
            Point start = window.getFirst();
            long span = end.time - start.time;
            if (window.size() < 6 || span < 400 || span > 700) return false;

            double gyro = 0, peak = 0;
            long peakTime = 0;
            Point previous = start;
            for (Point p : window) {
                if (p == start) continue;
                gyro += (previous.speed + p.speed) * (p.time - previous.time) / 2000;
                double step = previous.angle(p);
                if (step > peak + 1e-9) {
                    peak = step;
                    peakTime = p.time;
                }
                previous = p;
            }
            if (start.angle(end) / RAD + 1e-9 < Math.max(25, Math.max(gyro + 20, gyro * 4))) return false;
            // Overlapping windows can contain the same isolated jump.
            if (firstPeak == null) firstPeak = peakTime;
            return firstPeak != peakTime;
        }

        private static void append(ArrayDeque<Point> points, Point point, long maxGap) {
            Point last = points.peekLast();
            if (last != null && (point.time <= last.time || point.time - last.time > maxGap)) points.clear();
            points.addLast(point);
        }
    }
}

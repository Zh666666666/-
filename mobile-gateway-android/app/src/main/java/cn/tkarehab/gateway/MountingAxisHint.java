package cn.tkarehab.gateway;

import java.util.ArrayDeque;
import java.util.EnumMap;

final class MountingAxisHint {
    private final EnumMap<SensorPlacement, Window> windows = new EnumMap<>(SensorPlacement.class);

    void reset(SensorPlacement placement) {
        windows.remove(placement);
    }

    // A replacement invalidates the old window even if its first frame is unusable.
    String inspect(SensorSample s) {
        Window window = windows.get(s.placement);
        if (window == null || !window.device.equals(s.gatewayDeviceId) || window.revision != s.placementRevision) {
            window = new Window(s.gatewayDeviceId, s.placementRevision);
            windows.put(s.placement, window);
        }
        if (!Double.isFinite(s.ax) || !Double.isFinite(s.ay) || !Double.isFinite(s.az)
                || !Double.isFinite(s.rawRoll) || !Double.isFinite(s.rawPitch) || !Double.isFinite(s.rawYaw)
                || !Double.isFinite(s.gx) || !Double.isFinite(s.gy) || !Double.isFinite(s.gz)
                || ImuHealthDetector.allZero(s.ax, s.ay, s.az)
                || ImuHealthDetector.saturated(s.gx) || ImuHealthDetector.saturated(s.gy)
                || ImuHealthDetector.saturated(s.gz)) return window.hint;

        double x = s.gx * s.gx;
        double total = x + s.gy * s.gy + s.gz * s.gz;
        if (total >= 15 * 15) window.add(new Energy(x, total));
        return window.hint;
    }

    private record Energy(double x, double total) {}

    private static final class Window {
        final String device;
        final long revision;
        final ArrayDeque<Energy> frames = new ArrayDeque<>();
        String hint;

        Window(String device, long revision) {
            this.device = device;
            this.revision = revision;
        }

        void add(Energy frame) {
            if (frames.size() == 60) frames.removeFirst();
            frames.addLast(frame);
            if (frames.size() < 15) return;

            double x = 0, total = 0;
            for (Energy e : frames) {
                x += e.x();
                total += e.total();
            }
            double share = x / total;
            if (share >= 0.70 || (hint != null && share >= 0.60)) {
                hint = "佩戴方向提示：主运动轴偏向 Roll/X（" + Math.round(share * 100)
                        + "%），建议旋转 90° 使 Y/Pitch 对齐屈伸轴并重新归零";
            } else {
                hint = null;
            }
        }
    }
}

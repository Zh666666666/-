package cn.tkarehab.gateway;

import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.util.Arrays;

public final class MotionReplay {
    private static void check(boolean ok) {
        if (!ok) throw new AssertionError("motion window isolation");
    }

    private static void exerciseWindow() {
        for (boolean keyed : new boolean[]{false, true}) {
            MotionWindow w = new MotionWindow(keyed);
            check(w.accept(true, "A", 1, 0, 0, 0, 0, 0) == null);
            check(w.accept(false, "A", 1, 1, 0, 0, 0, 0) == null);
            check(w.accept(false, "B", 1, 3, 0, 0, 0, 0) != null);
            for (int i = 1; i <= 110; i++) {
                w.accept(true, "A", 1, i*20, 0, 0, 0, 0);
                check(w.diagnosticAngle() == null);
                int flip = i > 90 ? 180 : 0;
                double pitch = i > 90 ? 180 - i : i;
                KneeAngleCalculator.Result sent = w.accept(false, "B", 1, i*20+3, pitch, flip, pitch, flip);
                check(sent.flexion == pitch);
                check(keyed ? Math.abs(w.diagnosticAngle() - i) < 1e-6 : w.diagnosticAngle() == null);
            }
            w.accept(true, "A", 1, 2500, 0, 0, 0, 0);
            w.accept(false, "B", 1, 2503, 0, 0, 0, 0);
            check(w.diagnosticAngle() == null);
            check(w.accept(false, "B", 2, 2510, 0, 0, 0, 0) == null);
            check(w.accept(true, "A", 1, 2511, 0, 0, 0, 0) == null);
            check(w.accept(true, "A", 2, 2512, 0, 0, 0, 0) != null);
            check(w.accept(false, "C", 2, 2513, 0, 0, 0, 0) == null);
            MotionWindow reconnected = new MotionWindow(keyed);
            w.accept(true, "A", 2, 2514, 0, 0, 0, 0);
            check(reconnected.accept(false, "C", 2, 2515, 0, 0, 0, 0) == null);
        }
    }

    public static void main(String[] args) throws Exception {
        exerciseWindow();
        BufferedReader input = new BufferedReader(new InputStreamReader(System.in));
        MotionShadow shadow = new MotionShadow(false);
        MotionShadow.Clock clock = new MotionShadow.Clock(20, null);
        int checked = 0;
        String line;
        while ((line = input.readLine()) != null) {
            String[] parts = line.split(" ");
            if ("reset".equals(parts[0])) {
                shadow = new MotionShadow(Boolean.parseBoolean(parts[1]));
                clock = new MotionShadow.Clock(Integer.parseInt(parts[2]), 0);
                continue;
            }
            Number actual;
            if ("tick".equals(parts[0])) {
                actual = clock.correct(Long.parseLong(parts[1]));
            } else {
                double[] q = Arrays.stream(parts, 1, 9).mapToDouble(Double::parseDouble).toArray();
                actual = shadow.angle(Arrays.copyOf(q, 4), Arrays.copyOfRange(q, 4, 8));
            }
            String expected = parts[parts.length - 1];
            if ("null".equals(expected) ? actual != null : actual == null ||
                    !(Math.abs(actual.doubleValue() - Double.parseDouble(expected)) < 1e-7)) {
                throw new AssertionError(line + " produced " + actual);
            }
            checked++;
        }
        System.out.println(checked);
    }
}

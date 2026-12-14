package cn.tkarehab.gateway;

import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.util.Arrays;

public final class MotionReplay {
    public static void main(String[] args) throws Exception {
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

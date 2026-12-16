package cn.tkarehab.gateway;

import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.util.HexFormat;

// Offline substitute for the SDK's attitude-mode keys, not a BLE driver.
public final class Bt50Replay {
    private static void verifyCalibration() {
        double[] rest = {0, 0, 0};
        double[][][] poses = {{rest, rest}, {rest, {0, 35, 0}}, {rest, rest}, {rest, {0, 50, 0}}};
        CalibratedHinge hinge = new CalibratedHinge(poses);
        if (hinge.measure(rest, 0, rest, 200) == null || hinge.measure(rest, 0, rest, 201) != null
                || hinge.measure(rest, 0, new double[]{180, 0, 0}, 0) != null) {
            throw new AssertionError("Invalid pair or undefined projection");
        }
        for (double[] invalid : new double[][]{{0, 0, 0}, {0, 130, 0}, {50, 0, 0},
                {0, -50, 0}, {Double.NaN, 0, 0}}) {
            poses[3][1] = invalid;
            expectRejection(poses);
        }
        poses[3][1] = new double[]{0, 50, 0};
        poses[2][1] = new double[]{0, 8, 0};
        expectRejection(poses);
    }

    private static void expectRejection(double[][][] poses) {
        try {
            new CalibratedHinge(poses);
            throw new AssertionError("Invalid calibration accepted");
        } catch (IllegalArgumentException expected) {
            // Invalid calibration must not yield a usable estimator.
        }
    }

    public static void main(String[] args) throws Exception {
        verifyCalibration();
        if (KneeAngleCalculator.calculate(0, 0, 200, 10) == null
                || KneeAngleCalculator.calculate(0, 0, 201, 10) != null) {
            throw new AssertionError("Web and gateway must share a 200 ms limit");
        }
        BufferedReader input = new BufferedReader(new InputStreamReader(System.in));
        SoftwareZeroCalibration[] zero = new SoftwareZeroCalibration[2];
        long[] last = new long[2];
        double[] pitch = new double[2];
        double[][] current = new double[2][];
        double[][][] calibration = new double[4][2][];
        int pose = 0;
        CalibratedHinge hinge = null;
        GuidedHinge trial = null;
        boolean guiding = false;
        long trialBase = 0;
        String line;
        while ((line = input.readLine()) != null) {
            if (line.equals("guide")) {
                trial = new GuidedHinge(0);
                guiding = true;
                continue;
            }
            if (line.equals("reset") || line.equals("train")) {
                guiding = false;
                zero = new SoftwareZeroCalibration[2];
                current = new double[2][];
                if (line.equals("train")) {
                    if (pose != 4) throw new AssertionError("Expected four paired poses");
                    hinge = new CalibratedHinge(calibration);
                    trial.confirm(trialBase);
                    if (trial.stage() != GuidedHinge.Stage.PREVIEW) {
                        throw new AssertionError("Trial calibration rejected: " + trial.stage() + "/" + trial.fault());
                    }
                } else {
                    calibration = new double[4][2][];
                    hinge = null;
                    pose = 0;
                }
                continue;
            }
            String[] fields = line.split(" ");
            int side = Integer.parseInt(fields[0]);
            byte[] packet = HexFormat.of().parseHex(fields[2]);
            if (packet.length != 20 || packet[0] != 0x55 || packet[1] != 0x61) {
                throw new IllegalArgumentException("Unexpected attitude frame");
            }
            ByteBuffer bytes = ByteBuffer.wrap(packet).order(ByteOrder.LITTLE_ENDIAN);
            bytes.position(2);
            double[] v = new double[9];
            for (int i = 0; i < v.length; i++) {
                v[i] = bytes.getShort() * (i < 3 ? 16.0 : i < 6 ? 2000.0 : 180.0) / 32768;
            }
            last[side] = Long.parseLong(fields[1]);
            if (guiding || hinge != null) {
                long at = last[side] + (guiding ? 0 : trialBase);
                trial.add(side, side == 0 ? "T" : "S", 1, at, v[6], v[7], v[8],
                        Math.hypot(v[3], Math.hypot(v[4], v[5])));
                if (guiding) {
                    trialBase = at + 10;
                    continue;
                }
            }
            if (zero[side] == null) zero[side] = new SoftwareZeroCalibration(v[6], v[7], v[8]);
            current[side] = java.util.Arrays.copyOfRange(v, 6, 9);
            if (hinge == null) {
                calibration[pose][side] = current[side];
                if (side == 1) pose++;
            }
            Double candidate = hinge == null ? null : hinge.measure(current[0], last[0], current[1], last[1]);
            pitch[side] = zero[side].calibratedPitch(v[7]);
            KneeAngleCalculator.Result a = zero[0] == null || zero[1] == null ? null
                    : KneeAngleCalculator.calculate(last[0], pitch[0], last[1], pitch[1]);
            boolean single = a == null;
            if (single) a = KneeAngleCalculator.provisionalFromSingle(pitch[side]);
            System.out.println(java.util.Arrays.toString(v) + "|" + pitch[side] + "|"
                    + a.flexion + "|" + a.confidence + "|" + single + "|" + candidate
                    + "|" + zero[side].calibratedRoll(v[6]) + "|" + zero[side].calibratedYaw(v[8])
                    + "|" + trial.angle() + "|" + trial.stage() + "|" + trial.fault());
        }
    }
}

package cn.tkarehab.gateway;

import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.util.HexFormat;

// Offline substitute for the SDK's attitude-mode keys, not a BLE driver.
public final class Bt50Replay {
    public static void main(String[] args) throws Exception {
        if (KneeAngleCalculator.calculate(0, 0, 200, 10) == null
                || KneeAngleCalculator.calculate(0, 0, 201, 10) != null) {
            throw new AssertionError("Web and gateway must share a 200 ms limit");
        }
        BufferedReader input = new BufferedReader(new InputStreamReader(System.in));
        SoftwareZeroCalibration[] zero = new SoftwareZeroCalibration[2];
        long[] last = new long[2];
        double[] pitch = new double[2];
        String line;
        while ((line = input.readLine()) != null) {
            if (line.equals("reset")) {
                zero = new SoftwareZeroCalibration[2];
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
            if (zero[side] == null) zero[side] = new SoftwareZeroCalibration(v[6], v[7], v[8]);
            last[side] = Long.parseLong(fields[1]);
            pitch[side] = zero[side].calibratedPitch(v[7]);
            KneeAngleCalculator.Result a = zero[0] == null || zero[1] == null ? null
                    : KneeAngleCalculator.calculate(last[0], pitch[0], last[1], pitch[1]);
            boolean single = a == null;
            if (single) a = KneeAngleCalculator.provisionalFromSingle(pitch[side]);
            System.out.println(java.util.Arrays.toString(v) + "|" + pitch[side] + "|"
                    + a.flexion + "|" + a.confidence + "|" + single);
        }
    }
}

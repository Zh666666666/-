package cn.tkarehab.gateway;

import java.io.BufferedReader;
import java.io.InputStreamReader;

// Synthetic callbacks after software zero, through the same window as PlatformGateway.
public final class CallbackReplay {
    public static void main(String[] args) throws Exception {
        BufferedReader input = new BufferedReader(new InputStreamReader(System.in));
        MotionWindow window = new MotionWindow(false);
        StringBuilder output = new StringBuilder();
        String line;
        while ((line = input.readLine()) != null) {
            if ("reset".equals(line)) {
                window = new MotionWindow(false);
                continue;
            }
            String[] parts = line.split(" ");
            double pitch = Double.parseDouble(parts[2]);
            KneeAngleCalculator.Result result = window.accept("THIGH".equals(parts[0]), parts[0],
                    1, Long.parseLong(parts[1]), pitch, 0, pitch - 40, 0);
            if (result == null) output.append("single");
            else output.append(result.flexion).append(' ').append(result.confidence);
            output.append('\n');
        }
        System.out.print(output);
    }
}

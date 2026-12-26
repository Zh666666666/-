import type { SensorSampleItem } from "../src/lib/rehab";

// Pure, synthetic gateway-output fixtures. No transport, database or external AI.
export const epoch = Date.UTC(2026, 0, 1);
export const calibration = { quality: "GOOD", thighDeviceId: "sim-T", shankDeviceId: "sim-S" } as const;
export function motion(hz = 20, cycles = 3, peak = 110, seed = 0) {
  const frames: SensorSampleItem[] = [];
  for (let i = 0; i <= hz * 4 * cycles; i++) {
    const phase = Math.PI * i / (2 * hz);
    for (const placement of ["THIGH", "SHANK"] as const) {
      const thigh = placement === "THIGH";
      const noise = seed ? Math.sin(i * 137 + seed * 17 + Number(thigh)) : 0;
      const angle = Math.max(0, peak * (1 - Math.cos(phase)) / 2 + noise);
      const id = "sim-" + placement + "-" + i;
      frames.push({
        id, gatewaySampleId: id, patientId: "sim", sessionId: "sim-session", placementRevision: 1,
        deviceId: thigh ? "sim-T" : "sim-S", placement, source: "HARDWARE",
        recordedAt: new Date(epoch + Math.round(i * 1000 / hz) + (thigh ? 0 : 3)).toISOString(),
        roll: 0, pitch: thigh ? 0 : angle, yaw: 0, ax: 0, ay: 0, az: 1,
        gx: 0, gy: thigh ? 0 : peak * Math.PI / 4 * Math.sin(phase), gz: 0,
        flexionAngle: angle, extensionAngle: 0, confidence: 0.95, batteryLevel: null,
        signalStrength: null, kneeAngleMode: "DUAL_SENSOR", clinicalEligible: true,
      });
    }
  }
  return frames;
}

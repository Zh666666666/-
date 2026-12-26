import assert from "node:assert/strict";
import test from "node:test";
import { accelAllZero, imuDiagnostics } from "./imu-health";
import { calculateRehabMetrics } from "./rehab-metrics";
import { resolveTrustedClinicalPairAngle } from "./sensor-ingestion";

function stream(angles: number[]) {
  return angles.map((pitch, i) => ({
    id: String(i), recordedAt: new Date(i * 100).toISOString(), patientId: "p", deviceId: "a",
    placement: "THIGH" as const, source: "HARDWARE" as const, roll: 0, pitch, yaw: 0,
    ax: 0, ay: 0, az: 1, gx: 0, gy: 0.061, gz: 0, confidence: .92,
    kneeAngleMode: "DUAL_SENSOR" as const, flexionAngle: 30, extensionAngle: 0,
    clinicalEligible: true, batteryLevel: null, signalStrength: null, sessionId: "s",
  }));
}

test("strict zero acceleration on either side blocks a trusted pair", () => {
  const [current] = stream([0]);
  assert.equal(accelAllZero({ ax: 0, ay: 0, az: null }), false);
  assert.equal(accelAllZero({ ...current, az: .0001 }), false);
  const opposite = { ...current, placement: "SHANK", deviceId: "b" };
  const opts = { current, opposite, currentBindingMatches: true,
    calibration: { quality: "GOOD", thighDeviceId: "a", shankDeviceId: "b" } };
  assert.equal(resolveTrustedClinicalPairAngle(opts), 30);
  assert.equal(resolveTrustedClinicalPairAngle({ ...opts, current: { ...current, az: 0 } }), null);
  assert.equal(resolveTrustedClinicalPairAngle({ ...opts, opposite: { ...opposite, az: 0 } }), null);
});

test("sustained rotation with near-zero gyro blocks metrics", () => {
  const samples = stream([0, 4, 8, 12, 16, 20]);
  samples[0].az = 0;
  const metrics = calculateRehabMetrics({ samples, clinicalRecords: [] });
  assert.deepEqual(metrics.dataQuality.reasonCodes.slice(0, 2), ["ACCEL_ALL_ZERO", "GYRO_ZERO_POSE_MOTION"]);
  assert.equal(metrics.clinicalEligible, false);
  assert.equal(metrics.dataQuality.measurementStatus, "TECHNICAL_ISSUE");
});

test("static, wraparound, isolated jumps and responding gyro are safe", () => {
  for (const angles of [[0,0,0,0,0], [178,179,-180,-179,-178], [0,0,0,60,60,60]]) {
    assert.deepEqual(imuDiagnostics(stream(angles)), []);
  }
  assert.deepEqual(imuDiagnostics(stream([0,10,20,30,20,10,0]).map(s => ({ ...s, gx: 30 }))), []);
});

test("separate devices, gaps and missing gyro break the window", () => {
  const frames = stream([0,5,10,15,20,25]);
  assert.deepEqual(imuDiagnostics(frames.map((s,i) => ({ ...s, deviceId: String(i % 2) }))), []);
  assert.deepEqual(imuDiagnostics(frames.map((s,i) => i === 3 ? { ...s, gx: null } : s)), []);
  assert.deepEqual(imuDiagnostics(frames.map((s,i) => ({ ...s, recordedAt: new Date(i * 500) }))), []);
});

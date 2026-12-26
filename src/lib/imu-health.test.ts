import assert from "node:assert/strict";
import test from "node:test";
import { accelAllZero, imuDiagnostics, summarizeImuHealth } from "./imu-health";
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

// Synthetic patterns model the two captures without including device identifiers.
function afterStartup(angles: number[], speed = 5) {
  return stream([0, ...angles]).map((f, i) => ({
    ...f, gy: speed, recordedAt: new Date(i ? 2900 + i * 100 : 0),
  }));
}

test("F9 startup, isolated step, wraparound and fast flexion are safe", () => {
  const startup = stream([0,0,0,60,60,60,60,60]).map(f => ({ ...f, gy: 2, deviceId: "F9" }));
  assert.deepEqual(imuDiagnostics([{ ...stream([0])[0], recordedAt: new Date(-5000) }, ...startup]), []);
  assert.equal(summarizeImuHealth(startup)[0].divergenceWindows, 0);
  const step = afterStartup([0,0,0,0,0,60,60,60,60,60]);
  assert.equal(summarizeImuHealth(step)[0].divergenceWindows, 5);
  assert.deepEqual(imuDiagnostics(step), []);
  assert.deepEqual(imuDiagnostics(afterStartup([177,178,179,-180,-179,-178,-177])
    .map(f => ({ ...f, yaw: f.pitch, pitch: 0 }))), []);
  assert.deepEqual(imuDiagnostics(afterStartup([0,15,30,45,60,75,60,45,30,15,0], 150)), []);
});

test("D7 sustained divergence, periodic runs and signed saturation are counted independently", () => {
  const frames = afterStartup(Array.from({ length: 20 }, (_, i) => i * 5))
    .map((f, i) => ({ ...f, deviceId: "D7", az: [8,9,13,18].includes(i) ? 0 : 1,
      gx: i === 20 ? -1999 : 0 }));
  assert.deepEqual(imuDiagnostics(frames).map(f => f.code),
    ["POSE_GYRO_DIVERGENCE","ACCEL_ALL_ZERO","GYRO_NEAR_SATURATION"]);
  assert.deepEqual(summarizeImuHealth(frames), [{
    deviceId: "D7", placement: "THIGH", frameCount: 21, accelAllZeroFrames: 4,
    accelAllZeroRatio: 4/21, accelAllZeroSegments: 3, medianIntervalMs: 500,
    periodicity: "PERIODIC_ACCEL_ALL_ZERO", nearSaturationFrames: 1, divergenceWindows: 2,
  }]);
});

test("window boundaries, missing continuity, startup and spike exclusion", () => {
  const frames = afterStartup([0,5,10,15,20,25,30], 10);
  assert.equal(imuDiagnostics(frames.slice(0,-1)).length, 0);
  assert.equal(imuDiagnostics(frames)[0].code, "POSE_GYRO_DIVERGENCE");
  for (const change of [{ az: 0 }, { gz: 1980 }, { recordedAt: new Date(3501) }]) {
    assert.equal(summarizeImuHealth(frames.map((f,i) => i === 4 ? {...f,...change} : f))[0].divergenceWindows, 0);
  }
  assert.deepEqual(summarizeImuHealth(frames.map((f,i) => i >= 4 ? {...f, zeroKey: "reset"} : f))
    .map(s => s.divergenceWindows), [0, 0]);
  assert.equal(summarizeImuHealth(frames.slice(1))[0].divergenceWindows, 0);
  assert.equal(summarizeImuHealth(frames.map(f => ({...f, gy: 10.01})))[0].divergenceWindows, 0);
});

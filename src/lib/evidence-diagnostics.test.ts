import assert from "node:assert/strict";
import test from "node:test";
import { evidenceDiagnostics } from "./evidence-diagnostics";

function sample(ms: number, deviceId = "a") {
  return {
    id: deviceId + ms, deviceId, deviceName: "synthetic", placement: "THIGH" as const,
    recordedAt: new Date(ms).toISOString(), roll: 0, pitch: 0, yaw: 0,
    ax: 0, ay: 0, az: 1, gx: 0, gy: 0, gz: 0,
  };
}

test("isolates health findings and repeated timestamps by device and placement", () => {
  const [a, b, other] = evidenceDiagnostics([
    { ...sample(0), az: 0 }, sample(0, "b"), { ...sample(0), placement: "SHANK" },
    { ...sample(0), gx: -1980 }, { ...sample(100), az: 0 },
    sample(150), { ...sample(200), az: 0 },
  ]);
  assert.equal(a.axes.sameTimestampCount, 1);
  assert.equal(a.health.accelAllZeroFrames, 3);
  assert.equal(a.health.medianIntervalMs, 100);
  assert.equal(a.health.periodicity, "PERIODIC_ACCEL_ALL_ZERO");
  assert.equal(a.health.nearSaturationFrames, 1);
  assert.deepEqual(a.findings.map(f => f.code), ["ACCEL_ALL_ZERO", "GYRO_NEAR_SATURATION"]);
  for (const device of [b, other]) {
    assert.equal(device.axes.sameTimestampCount, 0);
    assert.deepEqual(device.findings, []);
  }
});

test("uses squared gyro energy and inclusive 70% X threshold regardless of pose span", () => {
  const rows = [2, 1, 1, 1].map((gx, i) => ({
    ...sample(i), gx, gy: Number(i < 2), gz: Number(i === 2),
  }));
  const [{ axes }] = evidenceDiagnostics(rows);
  assert.deepEqual([axes.Ex, axes.Ey, axes.Ez, axes.dominantAxis], [.7, .2, .1, "Roll/X"]);
  assert.match(axes.advice!, /旋转 90°/);
  assert.equal(evidenceDiagnostics([...rows, { ...sample(4), gy: 1 }])[0].axes.advice, null);
});

test("interpolates P95 minus P05 and handles ties, stillness and empty input", () => {
  const [{ axes }] = evidenceDiagnostics([sample(0), {
    ...sample(1), roll: 100, pitch: -20, yaw: 40, gy: 1, gz: 1,
  }]);
  assert.deepEqual([axes.roll, axes.pitch, axes.yaw, axes.dominantAxis], [90, 18, 36, null]);
  const [{ axes: still }] = evidenceDiagnostics([sample(0)]);
  assert.deepEqual([still.Ex, still.Ey, still.Ez, still.dominantAxis, still.advice], Array(5).fill(null));
  assert.deepEqual(evidenceDiagnostics([]), []);
});

test("torn gyro and acceleration frames cannot dominate the energy summary", () => {
  const [{ axes }] = evidenceDiagnostics([{ ...sample(0), gy: 20 }, { ...sample(1), gx: 1997 },
    { ...sample(2), gx: 900, az: 15.94 }, { ...sample(3), gx: 900, az: 0 }]);
  assert.equal(axes.Ey, 1);
  assert.equal(axes.dominantAxis, "Pitch/Y");
});

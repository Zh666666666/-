import assert from "node:assert/strict";
import test from "node:test";
import { Vector3 } from "three";
import { correctTiltWithGravity, restorePhysicalAttitude, sensorAttitude } from "./sensor-attitude";

const x = [1, 0, 0] as const;
const y = [0, 1, 0] as const;
const z = [0, 0, 1] as const;

for (const [name, angles, expected] of [
  ["zero", [0, 0, 0], [x, [0, 0, -1], y]],
  ["yaw +90", [0, 0, 90], [[0, 0, -1], [-1, 0, 0], y]],
  ["pitch +90", [0, 90, 0], [[0, -1, 0], [0, 0, -1], x]],
  ["roll +90", [90, 0, 0], [x, y, z]],
  ["ZYX composition", [90, 90, 90], [[0, -1, 0], [0, 0, -1], x]],
] as const) {
  test(`WIT local axes in Three.js at ${name}`, () => {
    const rotation = sensorAttitude(angles[0], angles[1], angles[2]);
    const axes = [x, y, z].map(axis => new Vector3(...axis).applyQuaternion(rotation));
    axes.forEach((axis, i) => {
      assert.ok(axis.distanceTo(new Vector3(...expected[i])) < 1e-12, `XYZ`[i]);
    });
    assert.ok(Math.abs(axes[0].cross(axes[1]).dot(axes[2]) - 1) < 1e-12);
  });
}

// Flat, logo up, 2026-12-29. ACC measures the world up vector in local axes.
for (const [side, uploaded, offset, expected, acc] of [
  ["THIGH", [162.819, -40.762, -15.093], [-158.523, 40.575, 143.358], [4.296, -0.187, 128.265], [-0.0068, 0.0649, 1.0015]],
  ["SHANK", [2.476, -4.861, 120.045], [-1.762, 9.107, 158.376], [0.714, 4.246, -81.579], [0.0181, -0.0591, 1.0229]],
] as const) {
  test(`restores flat logo-up ${side} from gateway angles`, () => {
    const sample = Object.freeze({ roll: uploaded[0], pitch: uploaded[1], yaw: uploaded[2] });
    assert.equal(restorePhysicalAttitude(sample, null), sample);
    const { roll, pitch, yaw } = restorePhysicalAttitude(sample, {
      roll: offset[0], pitch: offset[1], yaw: offset[2],
    });
    [roll, pitch, yaw].forEach((v, i) => assert.ok(Math.abs(v - expected[i]) < 1e-9));
    const rotation = sensorAttitude(roll, pitch, yaw);
    assert.ok(new Vector3(...z).applyQuaternion(rotation).y > 0.99);
    assert.ok(new Vector3(...acc).normalize().applyQuaternion(rotation).y > 0.99);
  });
}

test("correctTiltWithGravity snaps lagging flipped IMU to clean gravity while ignoring torn or healthy frames", () => {
  // Healthy sensor within 8 deg stays untouched
  const healthy = { roll: -2.1, pitch: -3.7, yaw: -97.4, ax: 0.0527, ay: -0.0454, az: 1.0015, gx: -0.2, gy: -0.1, gz: 0.1 };
  assert.equal(correctTiltWithGravity(healthy), healthy);

  // Torn ACC=(0,0,0) or (0,0,6.05g) is rejected and stays untouched
  const tornZero = { roll: 10, pitch: 20, yaw: 30, ax: 0, ay: 0, az: 0, gx: 0, gy: 0, gz: 0 };
  const tornSpike = { roll: 10, pitch: 20, yaw: 30, ax: 0, ay: 0, az: 6.05, gx: 0, gy: 0, gz: 0 };
  assert.equal(correctTiltWithGravity(tornZero), tornZero);
  assert.equal(correctTiltWithGravity(tornSpike), tornSpike);

  // Lagging onboard Kalman (still says roll=35° when physically flipped upside-down ACC=(0,0,-1g))
  const laggingFlip = { roll: 35, pitch: -15, yaw: 61, ax: 0.01, ay: 0.0, az: -1.01, gx: 0.2, gy: 0.1, gz: 0 };
  const corrected = correctTiltWithGravity(laggingFlip);
  assert.equal(corrected.yaw, 61);
  assert.ok(Math.abs(Math.abs(corrected.roll) - 180) < 1, `expected upside-down roll, got ${corrected.roll}`);
  assert.ok(Math.abs(corrected.pitch) < 1, `expected level pitch, got ${corrected.pitch}`);
  // Local +Z now points straight down (-Y in Three.js)
  const q = sensorAttitude(corrected.roll, corrected.pitch, corrected.yaw);
  assert.ok(new Vector3(...z).applyQuaternion(q).y < -0.99);
});

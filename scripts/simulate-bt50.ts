import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Euler, Quaternion, Vector3 } from "three";
import { calculateRehabMetrics } from "../src/lib/rehab-metrics";
import type { SensorSampleItem } from "../src/lib/rehab";

const rad = Math.PI / 180;
const epoch = Date.UTC(2026, 0, 1);
const inputs: string[] = [];
const y = new Vector3(0, 1, 0);
function sequence(hz: number, peak: number, offset: number, mount: number, drop = false) {
  inputs.push("reset");
  const events = [];
  for (let i = 0; i <= 12 * hz; i++) {
    const phase = Math.PI * i / (2 * hz);
    const truth = peak * (1 - Math.cos(phase)) / 2;
    for (const side of [0, 1]) {
      if (drop && side && i > 6 * hz) continue;
      const ms = Math.round(1000 * i / hz) + side * 3;
      const rotation = new Quaternion().setFromAxisAngle(y, (offset + truth * side) * rad);
      const mounting = new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), mount * side * rad);
      rotation.multiply(mounting);
      const e = new Euler().setFromQuaternion(rotation, "ZYX");
      const gravity = new Vector3(0, 0, 1).applyQuaternion(rotation.clone().invert());
      const gyro = y.clone().multiplyScalar(side * peak * Math.PI / 4 * Math.sin(phase))
        .applyQuaternion(mounting.invert());
      const values = [...gravity.toArray(), ...gyro.toArray(), e.x / rad, e.y / rad, e.z / rad];
      const packet = Buffer.alloc(20);
      packet.writeUInt16BE(0x5561);
      values.forEach((v, k) => {
        const n = Math.round(v * 32768 / [16, 2000, 180][Math.floor(k / 3)]);
        packet.writeInt16LE(Math.min(32767, Math.max(-32768, n)), 2 + k * 2);
      });
      inputs.push([side, ms, packet.toString("hex")].join(" "));
      events.push({ side, ms, truth });
    }
  }
  return events;
}
const cases = [
  ...[10, 20, 50].map(hz => ({ name: "aligned-" + hz, events: sequence(hz, 110, -45, 0) })),
  { name: "pitch-fold", events: sequence(20, 110, 0, 0) },
  { name: "rotated-mount", events: sequence(20, 80, 0, 90) },
  { name: "drop", events: sequence(20, 110, -45, 0, true) },
  { name: "still", events: sequence(20, 0, -45, 0) },
];
function replay() {
  const dir = mkdtempSync(join(tmpdir(), "bt50-"));
  const src = "mobile-gateway-android/app/src/main/java/cn/tkarehab/gateway/";
  try {
    execFileSync("javac", ["-d", dir, src + "KneeAngleCalculator.java",
      src + "SoftwareZeroCalibration.java", "scripts/Bt50Replay.java"]);
    return execFileSync("java", ["-cp", dir, "cn.tkarehab.gateway.Bt50Replay"], {
      input: inputs.join("\n") + "\n", encoding: "utf8", maxBuffer: 8 * 1024 * 1024,
    }).trim().split(/\r?\n/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
const decoded = replay();
let cursor = 0;
const report = cases.map(({ name, events }) => {
  const baseline: Quaternion[] = [];
  const change: Quaternion[] = [];
  let maxError = 0, referenceError = 0;
  const shadow: number[] = [];
  const samples = events.map(({ side, ms, truth }, index): SensorSampleItem => {
    const [raw, pitch, angle, confidence, single] = decoded[cursor++].split("|");
    const [ax, ay, az, gx, gy, gz, roll, p, yaw] = JSON.parse(raw) as number[];
    assert.ok(Math.abs(Math.hypot(ax, ay, az) - 1) < 0.001);
    const q = new Quaternion().setFromEuler(new Euler(roll * rad, p * rad, yaw * rad, "ZYX"));
    baseline[side] ??= q.clone().invert();
    change[side] = q.multiply(baseline[side]);
    shadow.push(change[1] ? change[0].angleTo(change[1]) / rad : 0);
    // Compare only same-tick pairs. The web calculation below receives both asynchronous streams.
    if (side) {
      assert.equal(single, "false");
      maxError = Math.max(maxError, Math.abs(Number(angle) - truth));
      referenceError = Math.max(referenceError, Math.abs(change[0].angleTo(change[1]) / rad - truth));
    }
    if (name === "drop" && ms > 6203) assert.equal(single, "true");
    const id = name + "-" + index;
    return {
      id, gatewaySampleId: id, patientId: "sim", sessionId: name, placementRevision: 1,
      deviceId: side ? "S" : "T", placement: side ? "SHANK" : "THIGH", source: "HARDWARE",
      recordedAt: new Date(epoch + ms).toISOString(), roll, pitch: Number(pitch), yaw,
      ax, ay, az, gx, gy, gz, flexionAngle: Number(angle), confidence: Number(confidence),
      extensionAngle: null, batteryLevel: null, signalStrength: null,
      kneeAngleMode: single === "true" ? "SINGLE_SENSOR_PROVISIONAL" : "DUAL_SENSOR",
      clinicalEligible: single === "false",
    };
  });
  const evaluate = (samples: SensorSampleItem[]) => calculateRehabMetrics({ samples, now: new Date(epoch + 12010), clinicalRecords: [],
    calibration: { quality: "GOOD", thighDeviceId: "T", shankDeviceId: "S" } });
  const m = evaluate(samples);
  const candidate = evaluate(samples.map((s, i) => ({ ...s, flexionAngle: shadow[i] })));
  const peak = name === "rotated-mount" ? 80 : 110;
  assert.ok(referenceError < 0.05, name);
  if (name === "drop" || name === "still") {
    for (const result of [m, candidate]) {
      assert.equal(result.risk.score, null);
      assert.equal(result.clinicalEligible, false);
    }
  } else {
    assert.equal(candidate.training.repetitions, 3, name);
    assert.ok(Math.abs((candidate.rom.value ?? 0) - peak) <= 3, name);
  }
  return { name, frames: samples.length, maxError: +maxError.toFixed(3),
    shadowROM: candidate.rom.value, shadowReps: candidate.training.repetitions,
    referenceError: +referenceError.toFixed(3), rom: m.rom.value, reps: m.training.repetitions,
    risk: m.risk.level, accurate: maxError < 0.1 && (name === "still" || name === "drop" ||
      (m.training.repetitions === 3 && Math.abs((m.rom.value ?? 0) - peak) <= 3)) };
});
assert.equal(cursor, decoded.length);
console.table(report);
const failures = report.filter(r => !r.accurate);
if (failures.length) {
  console.error("Angle accuracy failed:", failures.map(r => r.name));
  process.exitCode = 1;
}

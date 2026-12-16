import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Euler, Quaternion, Vector3 } from "three";
import { Hinge } from "./bt50-hinge";
import { AutoHinge } from "./bt50-auto";
import { calculateRehabMetrics } from "../src/lib/rehab-metrics";
import { measurementVersion } from "../src/lib/measurement-version";
import { canAnalyzeSession } from "../src/lib/ai-evidence";
import type { SensorSampleItem } from "../src/lib/rehab";

const rad = Math.PI / 180;
const epoch = Date.UTC(2026, 0, 1);
const inputs: string[] = [];
const y = new Vector3(0, 1, 0);
const x = new Vector3(1, 0, 0);
const z = new Vector3(0, 0, 1);
type Mode = "bend" | "drop" | "sway" | "twist" | "whole" | "mixed";
function sequence(hz: number, peak: number, offset: number, mount: number, mode: Mode = "bend") {
  inputs.push("guide");
  const events = [];
  const previous: Quaternion[] = [];
  const calibration = [0, 35, 0, 50];
  // Exercise the Android trial with actual moving calibration sequences, not four snapshots.
  const guide = Array.from({length: 6 * hz}, (_, i) => {
    const seconds = i / hz;
    if (seconds < 1 || seconds >= 5) return 0;
    return (seconds < 3 ? 35 : 50) * (1 - Math.cos(Math.PI * (seconds - 1))) / 2;
  });
  const start = -calibration.length - guide.length;
  for (let i = start; i <= 12 * hz; i++) {
    const guiding = i < -calibration.length;
    if (i === -calibration.length) inputs.push("reset");
    if (i === 0) inputs.push("train");
    const phase = Math.PI * i / (2 * hz);
    const pulse = i < 0 ? 0 : (1 - Math.cos(phase)) / 2;
    const truth = guiding ? guide[i - start] : i < 0 ? calibration[i + calibration.length] : peak * pulse;
    for (const side of [0, 1]) {
      if (mode === "drop" && side && i > 6 * hz) continue;
      const ms = Math.round(1000 * (guiding ? i - start : i < 0 ? i + calibration.length : i) / hz) + side * 3;
      const rotation = new Quaternion().setFromAxisAngle(y, offset * rad);
      if (mode === "whole" || mode === "mixed") {
        rotation.premultiply(new Quaternion().setFromEuler(new Euler(pulse, -0.7 * pulse, pulse / 2)));
      }
      if (side) {
        rotation.multiply(new Quaternion().setFromAxisAngle(y, truth * rad));
        if (mode === "sway") rotation.multiply(new Quaternion().setFromAxisAngle(x, pulse));
        if (mode === "twist" || mode === "mixed") rotation.multiply(new Quaternion().setFromAxisAngle(z, pulse));
      }
      rotation.multiply(new Quaternion().setFromAxisAngle(z, (side ? mount : 27) * rad));
      const e = new Euler().setFromQuaternion(rotation, "ZYX");
      const gravity = new Vector3(0, 0, 1).applyQuaternion(rotation.clone().invert());
      const step = i > 0 || (guiding && i > start) ? previous[side].invert().multiply(rotation) : new Quaternion();
      const gyro = new Vector3(step.x, step.y, step.z).normalize()
        .multiplyScalar(step.angleTo(new Quaternion()) * hz / rad);
      previous[side] = rotation;
      const values = [...gravity.toArray(), ...gyro.toArray(), e.x / rad, e.y / rad, e.z / rad];
      const packet = Buffer.alloc(20);
      packet.writeUInt16BE(0x5561);
      values.forEach((v, k) => {
        const n = Math.round(v * 32768 / [16, 2000, 180][Math.floor(k / 3)]);
        packet.writeInt16LE(Math.min(32767, Math.max(-32768, n)), 2 + k * 2);
      });
      inputs.push([side, ms, packet.toString("hex")].join(" "));
      if (!guiding) events.push({ side, ms, truth });
    }
  }
  return events;
}
const cases = [
  ...[10, 20, 50].map(hz => ({ name: "aligned-" + hz, events: sequence(hz, 110, -45, 0) })),
  { name: "pitch-fold", events: sequence(20, 110, 0, 0) },
  { name: "rotated-mount", events: sequence(20, 80, 0, 90) },
  { name: "drop", events: sequence(20, 110, -45, 0, "drop") },
  { name: "whole", events: sequence(20, 0, -25, 67, "whole") },
  { name: "sway", events: sequence(20, 0, -25, 67, "sway") },
  { name: "twist", events: sequence(20, 0, -25, 67, "twist") },
  { name: "mixed", events: sequence(20, 110, -25, 67, "mixed") },
  { name: "still", events: sequence(20, 0, -45, 0) },
];
function replay() {
  const dir = mkdtempSync(join(tmpdir(), "bt50-"));
  const src = "mobile-gateway-android/app/src/main/java/cn/tkarehab/gateway/";
  try {
    execFileSync("javac", ["-d", dir, src + "KneeAngleCalculator.java",
      src + "MotionWindow.java", src + "MotionShadow.java", src + "GuidedHinge.java",
      src + "SoftwareZeroCalibration.java", "scripts/CalibratedHinge.java", "scripts/Bt50Replay.java"]);
    return execFileSync("java", ["-cp", dir, "cn.tkarehab.gateway.Bt50Replay"], {
      input: inputs.join("\n") + "\n", encoding: "utf8", maxBuffer: 8 * 1024 * 1024,
    }).trim().split(/\r?\n/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
const decoded = replay();
const bends = (axis: Vector3) => [35, 50].map(a => new Quaternion().setFromAxisAngle(axis, a * rad));
assert.throws(() => new Hinge(new Quaternion(), []), /Missing calibration/);
assert.throws(() => new Hinge(new Quaternion(), [new Quaternion(), ...bends(y)]), /Unusable calibration/);
assert.throws(() => new Hinge(new Quaternion(), [...bends(y), ...bends(x)]), /Inconsistent calibration/);
const testHinge = new Hinge(new Quaternion(), bends(y));
assert.equal(testHinge.measure(new Quaternion().setFromAxisAngle(x, Math.PI)), null);
// A contaminated bend can look plausible: quantify rather than silently accepting that assumption.
const sensitivity = [0, 5, 10, 20, 30].map(tilt => {
  const axis = y.clone().applyAxisAngle(z, tilt * rad);
  const hinge = new Hinge(new Quaternion(), bends(axis));
  const leakage = Math.abs(hinge.measure(new Quaternion().setFromAxisAngle(x, 45 * rad))!);
  const error = Math.abs(hinge.measure(new Quaternion().setFromAxisAngle(y, 110 * rad))! - 110);
  return { tilt, falseBendAt45: +leakage.toFixed(2), errorAt110: +error.toFixed(2) };
});
console.table(sensitivity);
assert.equal(sensitivity[0].falseBendAt45, 0);
assert.ok(sensitivity[4].falseBendAt45 > 20);
function pose(angles: number[]) {
  return new Quaternion().setFromEuler(new Euler(angles[6] * rad, angles[7] * rad, angles[8] * rad, "ZYX"));
}
let cursor = 0;
const report = cases.map(({ name, events }) => {
  const calibrationPose = () => pose(JSON.parse(decoded[cursor++].split("|")[0]));
  const relative = () => calibrationPose().invert().multiply(calibrationPose());
  const rest = relative();
  const first = relative();
  assert.ok(rest.angleTo(relative()) < rad, "Return to rest");
  const hinge = new Hinge(rest, [first, relative()]);
  const change: Quaternion[] = [];
  let maxError = 0, referenceError = 0;
  const shadow: (number | null)[] = [];
  const zeros: { zeroGeneration: string; offset: {roll: number; pitch: number; yaw: number} }[] = [];
  const versioned: SensorSampleItem[] = [];
  let trialError = 0, trialCount = 0, trialState = "";
  const angleVersion = "pitch-difference-v1";
  // Fixed simulated bracket specification, not derived from the training trajectory.
  const bracket = new Vector3(0, -1, 0).applyAxisAngle(z, -27 * rad);
  const auto = new AutoHinge(bracket);
  const unknown = new AutoHinge(null);
  const tracked: { ms: number; value: number; truth: number }[] = [];
  const samples = events.slice(8).map(({ side, ms, truth }, index): SensorSampleItem => {
    const [raw, pitch, angle, confidence, single, java, rollZeroed, yawZeroed, preview, stage, fault] = decoded[cursor++].split("|");
    const values = JSON.parse(raw) as number[];
    const [ax, ay, az, gx, gy, gz, roll, , yaw] = values;
    assert.ok(Math.abs(Math.hypot(ax, ay, az) - 1) < 0.001);
    change[side] = pose(values);
    auto.tick(ms);
    const measured = change[1] ? hinge.measure(change[0].clone().invert().multiply(change[1])) : 0;
    assert.ok(measured !== null);
    const estimate = java === "null" ? null : Number(java);
    if (single === "true") assert.equal(estimate, null, name + " stale or missing peer");
    else assert.ok(estimate !== null && Math.abs(estimate - measured) < 1e-6, name + " Java parity at " + ms);
    shadow.push(estimate === null ? null : Math.max(0, estimate));
    // Compare only same-tick pairs. The web calculation below receives both asynchronous streams.
    if (side) {
      if (preview !== "null") {
        trialCount++;
        trialError = Math.max(trialError, Math.abs(Number(preview) - truth));
      }
      const value = auto.update(ms, change[0], change[1]);
      assert.equal(unknown.update(ms, change[0], change[1]), null);
      if (value !== null) tracked.push({ ms, value, truth });
      assert.equal(single, "false");
      maxError = Math.max(maxError, Math.abs(Number(angle) - truth));
      referenceError = Math.max(referenceError, Math.abs(measured - truth));
    }
    if (name === "drop" && ms > 6203) assert.equal(single, "true");
    const id = name + "-" + index;
    trialState = stage === "FAILED" ? fault : stage;
    const frame: SensorSampleItem = {
      id, gatewaySampleId: id, patientId: "sim", sessionId: name, placementRevision: 1,
      deviceId: side ? "S" : "T", placement: side ? "SHANK" : "THIGH", source: "HARDWARE",
      recordedAt: new Date(epoch + ms).toISOString(), roll, pitch: Number(pitch), yaw,
      ax, ay, az, gx, gy, gz, flexionAngle: Number(angle), confidence: Number(confidence),
      extensionAngle: null, batteryLevel: null, signalStrength: null,
      kneeAngleMode: single === "true" ? "SINGLE_SENSOR_PROVISIONAL" : "DUAL_SENSOR",
      clinicalEligible: single === "false",
    };
    zeros[side] ??= { zeroGeneration: "legacy", offset: { roll, pitch: values[7], yaw } };
    versioned.push({ ...frame, roll: Number(rollZeroed), yaw: Number(yawZeroed),
      ...measurementVersion({ angleVersion, zeroGeneration: "legacy", softwareZero: zeros[side].offset }) });
    return frame;
  });
  const gated = calculateRehabMetrics({ samples: versioned.reverse(), now: new Date(epoch + 12010), clinicalRecords: [],
    calibration: { quality: "GOOD", thighDeviceId: "T", shankDeviceId: "S",
      baseline: { angleVersion, thigh: zeros[0], shank: zeros[1] } } });
  const blocked = gated.dataQuality.reasonCodes.includes("POSE_DISAGREEMENT");
  const offAxis = ["sway", "twist", "mixed"].includes(name);
  assert.equal(blocked, offAxis || ["pitch-fold", "rotated-mount", "whole"].includes(name), name);
  if (blocked) {
    assert.equal(gated.rom.value, null, name);
    assert.equal(gated.training.repetitions, null, name);
    assert.equal(gated.training.activeDurationSeconds, null, name);
    assert.equal(gated.risk.score, null, name);
    assert.equal(canAnalyzeSession("COMPLETED", gated), false, name);
  } else if (name.startsWith("aligned")) {
    assert.equal(gated.training.repetitions, 3, name);
    assert.equal(canAnalyzeSession("COMPLETED", gated), true, name);
  }
  assert.equal(trialState, offAxis ? "AXIS" : name === "drop" ? "SYNC" : "PREVIEW", name);
  if (!offAxis) assert.equal(trialCount, events.slice(8).filter(e => e.side).length, name);
  assert.ok(trialError < 0.05, name + " trial: " + trialError);
  const evaluate = (samples: SensorSampleItem[]) => calculateRehabMetrics({ samples, now: new Date(epoch + 12010), clinicalRecords: [],
    calibration: { quality: "GOOD", thighDeviceId: "T", shankDeviceId: "S" } });
  const m = evaluate(samples);
  const candidate = evaluate(samples.map((s, i) => ({ ...s, flexionAngle: shadow[i] })));
  const peak = name === "rotated-mount" ? 80 : 110;
  assert.ok(referenceError < 0.05, name);
  const negative = ["whole", "sway", "twist", "still"].includes(name);
  const held = tracked.filter(t => t.ms >= 8003);
  if (name === "drop") {
    assert.equal(auto.state, "gap");
  }
  if (negative || name === "drop" || name === "mixed") {
    assert.equal(tracked.length, 0, name);
  } else {
    assert.equal(held.length, events.filter(t => t.side && t.ms >= 8003).length, name);
    assert.ok(held.every(t => Math.abs(t.value - t.truth) < 0.1), name);
    assert.ok(tracked[0].ms > 7000, name);
  }
  if (negative) {
    assert.equal(candidate.training.activeDurationSeconds, 0, name);
    assert.equal(candidate.training.repetitions, 0, name);
    assert.equal(candidate.risk.score, null, name);
    if (name === "still") {
      assert.equal(m.risk.score, null);
      assert.equal(m.clinicalEligible, false);
    }
  } else if (name === "drop") {
    for (const result of [m, candidate]) {
      assert.equal(result.risk.score, null);
      assert.equal(result.clinicalEligible, false);
    }
  } else {
    assert.equal(candidate.training.repetitions, 3, name);
    assert.ok(Math.abs((candidate.rom.peakFlexion ?? 0) - peak) < 2, name);
    assert.ok(Math.abs((candidate.training.activeDurationSeconds ?? 0) - 11) <= 1, name);
    assert.equal(candidate.risk.level, peak === 110 ? "STABLE" : "WATCH", name);
    assert.ok(Math.abs((candidate.rom.value ?? 0) - peak) <= 3, name);
  }
  return { name, frames: samples.length, maxError: +maxError.toFixed(3),
    blocked, trialState, trialCount, trialError: +trialError.toFixed(3),
    auto: auto.state, held: held.length,
    shadowROM: candidate.rom.value, shadowReps: candidate.training.repetitions,
    seconds: candidate.training.activeDurationSeconds, peak: candidate.rom.peakFlexion, shadowRisk: candidate.risk.level,
    referenceError: +referenceError.toFixed(3), rom: m.rom.value, reps: m.training.repetitions,
    risk: m.risk.level, accurate: maxError < 0.1 && (negative || name === "drop" ||
      (m.training.repetitions === 3 && Math.abs((m.rom.value ?? 0) - peak) <= 3)) };
});
assert.equal(cursor, decoded.length);
assert.equal(report.reduce((n, row) => n + row.held, 0), 485);
console.table(report);
const failures = report.filter(r => !r.accurate);
console.log("Offline hinge checks passed:", report.length, "Android baseline failures:", failures.length);
if (failures.length) {
  console.error("Android baseline failures:", failures.map(r => r.name));
  if (!process.argv.includes("--shadow-only")) process.exitCode = 1;
}

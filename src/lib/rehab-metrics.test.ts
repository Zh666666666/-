import assert from "node:assert/strict";
import test from "node:test";

import { buildAiProviderEvidence } from "./ai-evidence";
import { buildDeterministicClinicalAnalysis } from "./ai-provider";
import { existsSync, readFileSync } from "node:fs";
import { motion, calibration, epoch } from "../../scripts/synthetic-motion";
import { gravityTiltDiagnostics, evidenceDiagnostics } from "./evidence-diagnostics";
import { isCorruptSixAxisFrame, hasAttitudeIntegrityFailure } from "./imu-health";
import { measurementVersion } from "./measurement-version";
import { gravityTiltFlexion, poseIssue } from "./pose-consistency";
import { resolveTrustedClinicalPairAngle } from "./sensor-ingestion";
import { buildSynchronizedPairs, calculateRehabMetrics, evidencePairs } from "./rehab-metrics";
import type { KneeDataPoint, SensorSampleItem } from "./rehab";

function sample(index: number, angle: number, overrides: Partial<SensorSampleItem> = {}): SensorSampleItem {
  return {
    id: `sample-${index}`,
    patientId: "patient-1",
    deviceId: "device-shank",
    sessionId: "session-1",
    placement: "SHANK",
    source: "HARDWARE",
    recordedAt: new Date(Date.UTC(2026, 6, 14, 10, 0, index)).toISOString(),
    roll: 0,
    pitch: angle,
    yaw: 0,
    ax: 0,
    ay: 0,
    az: 1,
    gx: 0,
    gy: 20,
    gz: 0,
    flexionAngle: angle,
    extensionAngle: 0,
    confidence: 0.9,
    batteryLevel: 80,
    signalStrength: 90,
    kneeAngleMode: "DUAL_SENSOR",
    clinicalEligible: true,
    ...overrides,
  };
}

const goodCalibration = {
  quality: "GOOD" as const,
  thighDeviceId: "device-thigh",
  shankDeviceId: "device-shank",
};

test("training duration ignores gyro-only motion, isolated spikes and discontinuous pairs", () => {
  const duration = (samples: SensorSampleItem[]) => calculateRehabMetrics({
    samples, calibration: goodCalibration, clinicalRecords: [],
    now: new Date(Date.UTC(2026, 6, 14, 10, 0, 9)),
  }).training.activeDurationSeconds;
  assert.equal(duration(pairedSamples([0, 0, 0, 90, 0, 0, 0])), 0);
  assert.equal(duration(pairedSamples([0, 30, 60, 90, 60, 30, 0])), 6);
  const step = pairedSamples([0, 0, 0, 80, 80, 80]);
  assert.equal(duration(step), 1);
  for (const change of [{ sessionId: "next" }, { placementRevision: 2 }, { deviceId: "replacement" }]) {
    assert.equal(duration(step.map((s, i) => i < 6 || ("deviceId" in change && s.placement === "THIGH")
      ? s : { ...s, ...change })), 0);
  }
  assert.equal(duration(step.map((s, i) => i < 6 ? s : {
    ...s, recordedAt: new Date(Date.parse(s.recordedAt) + 3000).toISOString(),
  })), 0);
});

function pairedSamples(angles: number[]) {
  const base = Date.UTC(2026, 6, 14, 10, 0, 0);
  return angles.flatMap((angle, index) => [
    sample(index * 2, angle, {
      placement: "THIGH",
      deviceId: "device-thigh",
      recordedAt: new Date(base + index * 1_000).toISOString(),
    }),
    sample(index * 2 + 1, angle, {
      placement: "SHANK",
      deviceId: "device-shank",
      recordedAt: new Date(base + index * 1_000 + 50).toISOString(),
    }),
  ]);
}

function record(index: number, angle: number, painScore = 2): KneeDataPoint {
  return {
    id: `record-${index}`,
    patientId: "patient-1",
    flexionAngle: angle,
    extensionAngle: 0,
    activityFrequency: 1,
    activityDuration: 1,
    painScore,
    batteryLevel: 80,
    signalStrength: 90,
    source: "MANUAL",
    recordedAt: new Date(Date.UTC(2026, 6, 14, 9, 0, index)).toISOString(),
  };
}

test("calculates robust ROM and completed repetitions from eligible dual-sensor samples", () => {
  const angles = [5, 8, 30, 70, 95, 70, 25, 7, 30, 80, 100, 75, 20, 6];
  const metrics = calculateRehabMetrics({
    samples: pairedSamples(angles),
    clinicalRecords: [],
    targetFlexion: 110,
    calibration: goodCalibration,
    now: new Date(Date.UTC(2026, 6, 14, 10, 0, 14)),
  });

  assert.equal(metrics.clinicalEligible, true);
  assert.ok((metrics.rom.value ?? 0) > 80);
  assert.ok((metrics.rom.peakFlexion ?? 0) >= 95);
  assert.equal(metrics.training.repetitions, 2);
  assert.equal(metrics.provenance, "HARDWARE");
});

test("fails closed when only provisional single-sensor angles are present", () => {
  const metrics = calculateRehabMetrics({
    samples: Array.from({ length: 20 }, (_, index) => sample(index, 40 + index, {
      confidence: 0.35,
      kneeAngleMode: "SINGLE_SENSOR_PROVISIONAL",
      clinicalEligible: false,
    })),
    clinicalRecords: [],
    now: new Date(Date.UTC(2026, 6, 14, 10, 0, 20)),
  });

  assert.equal(metrics.clinicalEligible, false);
  assert.equal(metrics.rom.value, null);
  assert.equal(metrics.risk.score, null);
  assert.equal(metrics.risk.level, "INSUFFICIENT_DATA");
});

test("keeps an experimental impact warning separate from a single-sensor clinical risk score", () => {
  const samples = Array.from({ length: 8 }, (_, index) => sample(index, 40 + index, {
    confidence: 0.35,
    kneeAngleMode: "SINGLE_SENSOR_PROVISIONAL",
    clinicalEligible: false,
  }));
  const impactBase = Date.UTC(2026, 6, 14, 10, 0, 2);
  samples[2] = { ...samples[2], recordedAt: new Date(impactBase).toISOString(), ax: 0.2, ay: 0.1, az: 0.2, gy: 520 };
  samples[3] = { ...samples[3], recordedAt: new Date(impactBase + 400).toISOString(), ax: 3.2, ay: 0, az: 0, gy: 600 };
  samples[4] = { ...samples[4], recordedAt: new Date(impactBase + 800).toISOString(), ax: 1, ay: 0, az: 0, gy: 20 };

  const metrics = calculateRehabMetrics({
    samples,
    clinicalRecords: [],
    now: new Date(Date.UTC(2026, 6, 14, 10, 0, 8)),
  });

  assert.equal(metrics.clinicalEligible, false);
  assert.equal(metrics.risk.score, null);
  assert.equal(metrics.risk.level, "INSUFFICIENT_DATA");
  assert.ok(metrics.warnings.some((warning) => warning.code === "POSSIBLE_FALL_IMPACT"));
});

test("does not report an impact when the high acceleration precedes the low-gravity sample", () => {
  const samples = Array.from({ length: 8 }, (_, index) => sample(index, 40 + index, {
    confidence: 0.35,
    kneeAngleMode: "SINGLE_SENSOR_PROVISIONAL",
    clinicalEligible: false,
  }));
  const impactBase = Date.UTC(2026, 6, 14, 10, 0, 2);
  samples[2] = { ...samples[2], recordedAt: new Date(impactBase).toISOString(), ax: 3.2, ay: 0, az: 0, gy: 600 };
  samples[3] = { ...samples[3], recordedAt: new Date(impactBase + 400).toISOString(), ax: 0.2, ay: 0.1, az: 0.2, gy: 40 };
  samples[4] = { ...samples[4], recordedAt: new Date(impactBase + 800).toISOString(), ax: 1, ay: 0, az: 0, gy: 20 };

  const metrics = calculateRehabMetrics({
    samples,
    clinicalRecords: [],
    now: new Date(Date.UTC(2026, 6, 14, 10, 0, 8)),
  });

  assert.ok(!metrics.warnings.some((warning) => warning.code === "POSSIBLE_FALL_IMPACT"));
});

test("detects regression, high pain and experimental fall-impact pattern", () => {
  const samples = pairedSamples([5, 20, 55, 90, 60, 20, 5, 25, 65, 95, 55, 15, 5]);
  const impactBase = Date.UTC(2026, 6, 14, 10, 0, 13);
  samples.push(
    sample(100, 0, { placement: "THIGH", deviceId: "device-thigh", recordedAt: new Date(impactBase).toISOString(), ax: 0.2, ay: 0.1, az: 0.2, gy: 520, kneeAngleMode: "SINGLE_SENSOR_PROVISIONAL", clinicalEligible: false }),
    sample(101, 0, { placement: "THIGH", deviceId: "device-thigh", recordedAt: new Date(impactBase + 400).toISOString(), ax: 3.2, ay: 0, az: 0, gy: 600, kneeAngleMode: "SINGLE_SENSOR_PROVISIONAL", clinicalEligible: false }),
    sample(102, 0, { placement: "THIGH", deviceId: "device-thigh", recordedAt: new Date(impactBase + 800).toISOString(), ax: 1, ay: 0, az: 0, gy: 20, kneeAngleMode: "SINGLE_SENSOR_PROVISIONAL", clinicalEligible: false }),
  );
  const records = [100, 102, 101, 80, 82, 81].map((angle, index) => ({
    ...record(index, angle, index === 5 ? 8 : 2),
    recordedAt: new Date(Date.UTC(2026, 6, 8 + index, 10, 0, 0)).toISOString(),
  }));
  const metrics = calculateRehabMetrics({
    samples,
    clinicalRecords: records,
    calibration: goodCalibration,
    now: new Date(Date.UTC(2026, 6, 14, 10, 0, 14)),
  });

  assert.ok(metrics.warnings.some((warning) => warning.code === "ROM_REGRESSION"));
  assert.ok(metrics.warnings.some((warning) => warning.code === "PAIN_HIGH"));
  assert.ok(metrics.warnings.some((warning) => warning.code === "POSSIBLE_FALL_IMPACT"));
  assert.equal(metrics.risk.level, "HIGH");
  assert.ok((metrics.risk.score ?? 0) >= 75);
});

test("accepts synchronized mapped devices without forcing software zero calibration", () => {
  const angles = [5, 20, 60, 90, 60, 20, 5, 25, 70, 95, 55, 15, 5];
  const withoutCalibration = calculateRehabMetrics({
    samples: pairedSamples(angles),
    clinicalRecords: [],
    now: new Date(Date.UTC(2026, 6, 14, 10, 0, 14)),
  });
  assert.equal(withoutCalibration.clinicalEligible, true);
  assert.equal(withoutCalibration.dataQuality.measurementStatus, "READY");
  assert.ok((withoutCalibration.rom.value ?? 0) > 60);
  assert.notEqual(withoutCalibration.risk.score, null);

  const unsynchronized = pairedSamples(angles).map((item) => (
    item.placement === "SHANK"
      ? { ...item, recordedAt: new Date(new Date(item.recordedAt).getTime() + 400).toISOString() }
      : item
  ));
  const failedPairing = calculateRehabMetrics({
    samples: unsynchronized,
    clinicalRecords: [],
    calibration: goodCalibration,
    now: new Date(Date.UTC(2026, 6, 14, 10, 0, 14)),
  });
  assert.equal(failedPairing.clinicalEligible, false);
  assert.equal(failedPairing.dataQuality.synchronizedPairs, 0);
  assert.equal(failedPairing.risk.score, null);
});

const angleVersion = "gravity-tilt-v2";
const zero = { zeroGeneration: "legacy", offset: { roll: 0, pitch: 0, yaw: 0 } };
const baseline = { angleVersion, thigh: zero, shank: zero };
const version = measurementVersion({ angleVersion, zeroGeneration: "legacy", softwareZero: zero.offset });

test("six-axis corruption boundaries and attitude findings are independent", () => {
  for (const frame of [{ ax: 0, ay: 0, az: 0 }, { ax: .01, gy: -1980 }, { ax: -15.8 }, { gz: 1980 }]) {
    assert.ok(isCorruptSixAxisFrame(frame));
  }
  assert.equal(isCorruptSixAxisFrame({ ax: .01, ay: 0, az: 0, gz: -1979 }), false);
  assert.equal(hasAttitudeIntegrityFailure([{ code: "ACCEL_ALL_ZERO" }, { code: "GYRO_NEAR_SATURATION" }]), false);
  for (const code of ["GYRO_ZERO_POSE_MOTION", "POSE_GYRO_DIVERGENCE"]) {
    assert.ok(hasAttitudeIntegrityFailure([{ code }]));
  }
});

test("v2 restores each reference, ignores yaw, checks 6 degree error and consecutive roll", () => {
  const thigh = { ...sample(0, 0), ...version, placement: "THIGH" as const, deviceId: goodCalibration.thighDeviceId,
    yaw: -170, zeroKey: '["legacy",90,10,170]' };
  const shank = { ...sample(0, 30), ...version, yaw: 170, zeroKey: '["legacy",0,-40,-170]' };
  const pair = { thigh, shank, flexionAngle: 30 };
  assert.ok(Math.abs(gravityTiltFlexion(thigh, shank)! - 30) < 1e-8);
  const both = gravityTiltFlexion({ ...thigh, pitch: 30 }, shank)!;
  assert.ok(both > 42 && both < 43);
  assert.equal(poseIssue([{ ...pair, flexionAngle: 36 }]), null);
  assert.equal(poseIssue([{ ...pair, flexionAngle: 36.1 }]), "POSE_DISAGREEMENT");
  assert.equal(poseIssue([{ ...pair, thigh: { ...thigh, zeroKey: "invalid" } }]), "POSE_ZERO_REQUIRED");
  assert.equal(poseIssue([{ ...pair, thigh: { ...thigh, roll: -181 } }]), "POSE_INCOMPLETE");
  const rolled = { thigh, shank: { ...shank, pitch: 0, roll: 46 }, flexionAngle: 46 };
  assert.equal(poseIssue([rolled, rolled, pair, rolled]), null);
  assert.equal(poseIssue([rolled, rolled, rolled]), "POSE_DISAGREEMENT");
  const args = { current: shank, opposite: thigh, calibration: goodCalibration, currentBindingMatches: true };
  assert.ok(Math.abs(resolveTrustedClinicalPairAngle(args)! - 30) < 1e-8);
  assert.equal(resolveTrustedClinicalPairAngle({ ...args, current: { ...shank, gx: 1997 } }), null);
});

test("impact windows break at torn frames and require three calm opposite-side frames for detachment", () => {
  const frames = motion(10).slice(0, 8).map(s => ({ ...s, ...version }));
  const leg = frames.filter(f => f.placement === "THIGH");
  const peers = frames.filter(f => f.placement === "SHANK").slice(0, 3).map(f => ({ ...f, gy: 0 }));
  leg[0].az = .3;
  leg[2].az = 3;
  leg[2].gx = 500;
  const warnings = (samples: SensorSampleItem[]) => calculateRehabMetrics({
    samples, clinicalRecords: [], now: new Date(epoch + 1000),
  }).warnings.map(w => [w.code, w.severity]);
  for (const fault of [{ az: 0 }, { ax: 15.94 }, { gx: 1997 }]) {
    assert.deepEqual(warnings(leg.map((f, i) => i === 1 ? { ...f, ...fault } : f)),
      [["SIX_AXIS_DEGRADED", "INFO"]]);
  }
  assert.deepEqual(warnings([...leg, ...peers]), [["SENSOR_DETACHED", "WATCH"]]);
  for (const legacy of [undefined, "pitch-difference-v1"]) {
    assert.deepEqual(warnings([...leg, ...peers].map(f => ({ ...f, angleVersion: legacy }))),
      [["POSSIBLE_FALL_IMPACT", "HIGH"]]);
  }
  for (const other of [[], peers.slice(1), peers.map(f => ({ ...f, gx: 80 })),
    peers.map(f => ({ ...f, sessionId: "other" }))]) {
    assert.deepEqual(warnings([...leg, ...other]), [["POSSIBLE_FALL_IMPACT", "HIGH"]]);
  }
});

test("only v2 tolerates up to one quarter corrupt per side and never ignores attitude failure", () => {
  const frames = motion(20).slice(0, -2).map(s => ({ ...s, ...version }));
  const evaluate = (samples: SensorSampleItem[]) => calculateRehabMetrics({
    samples, clinicalRecords: [], calibration: { ...calibration, baseline }, now: new Date(epoch + 12000),
  });
  const degraded = frames.map((f,i) => i % 8 === 0 ? { ...f, az: 0 } : f);
  const metrics = evaluate(degraded);
  assert.ok(metrics.clinicalEligible);
  assert.equal(metrics.training.repetitions, 3);
  assert.deepEqual(metrics.warnings.map(w => [w.code, w.severity]), [["SIX_AXIS_DEGRADED", "INFO"]]);
  assert.equal(evidencePairs(degraded).length, 80);
  assert.ok(evidencePairs(degraded).every(f => !isCorruptSixAxisFrame(f)));
  const excess = degraded.map((f,i) => i === 2 ? { ...f, gx: 1997 } : f);
  const broken = degraded.map(f => ({ ...f, gy: 0 }));
  assert.ok(evaluate(broken).dataQuality.reasonCodes.includes("GYRO_ZERO_POSE_MOTION"));
  for (const stream of [excess, broken, degraded.map(f => ({ ...f, angleVersion: "pitch-difference-v1" })),
    degraded.map(f => ({ ...f, angleVersion: undefined }))]) {
    assert.equal(evaluate(stream).rom.value, null);
    assert.deepEqual(evidencePairs(stream), []);
  }
});

test("v2 truncates detached poses but still rejects genuine gaps in a degraded cycle", () => {
  const frames = motion(10, 2, 80).map(s => ({ ...s, ...version }));
  const evaluate = (samples: SensorSampleItem[]) => calculateRehabMetrics({
    samples, clinicalRecords: [], calibration: { ...calibration, baseline }, now: new Date(epoch + 8100),
  });
  const detached = frames.map(f => {
    const time = Date.parse(f.recordedAt) - epoch;
    if (f.placement === "THIGH" || time < 4800) return f;
    return { ...f, roll: 100, az: time === 4903 ? .2 : time === 5003 ? 4 : 1, gx: time === 5003 ? 600 : 0 };
  });
  const result = evaluate(detached);
  assert.equal(result.training.repetitions, 1);
  assert.equal(result.clinicalEligible, true);
  assert.ok(result.warnings.some(w => w.code === "SENSOR_DETACHED"));
  const gap = frames.filter(f => Math.abs(Date.parse(f.recordedAt) - epoch - 2000) > 400);
  gap[2].az = 0;
  assert.equal(evaluate(gap).training.repetitions, 1);
});

const capture = "artifacts/real-leg-capture/leg-trial-20261226-225907-raw.json";
test("local real-leg replay with recorded software zeros and reconstructed v2 gateway estimates",
  { skip: !existsSync(capture) }, () => {
    type Raw = Omit<Parameters<typeof evidenceDiagnostics>[0][number], "deviceId" | "deviceName">;
    const data: { frames: Raw[]; softwareZeroFirst3s: Record<Raw["placement"], typeof zero.offset>;
      startedAt: string; endedAt: string } = JSON.parse(readFileSync(capture, "utf8"));
    const offsets = data.softwareZeroFirst3s;
    const rows = data.frames.map(f => {
      const offset = offsets[f.placement];
      return { ...f, deviceId: f.placement, deviceName: "replay", roll: f.roll - offset.roll,
        pitch: f.pitch - offset.pitch, yaw: (f.yaw - offset.yaw + 540) % 360 - 180 };
    }).sort((a,b) => Date.parse(a.recordedAt) - Date.parse(b.recordedAt));
    const { slipEvents, cleanGravityTiltRomDeg } = gravityTiltDiagnostics(rows, offsets);
    assert.equal(slipEvents.length, 1);
    assert.equal(slipEvents[0].placement, "THIGH");
    const impact = Date.parse(slipEvents[0].recordedAt);
    assert.ok(Math.abs(impact - Date.parse(data.startedAt) - 45243) < 2);
    const samples = rows.map((f,i) => sample(i, 0, { ...f, batteryLevel: null, signalStrength: null,
      ...measurementVersion({ angleVersion, zeroGeneration: "legacy", softwareZero: offsets[f.placement] }) }));
    for (const { thigh, shank } of buildSynchronizedPairs(samples.filter(f => !isCorruptSixAxisFrame(f)))) {
      thigh.flexionAngle = shank.flexionAngle = gravityTiltFlexion(thigh, shank);
    }
    const metrics = calculateRehabMetrics({ samples, clinicalRecords: [], now: new Date(data.endedAt),
      calibration: { quality: "GOOD", thighDeviceId: "THIGH", shankDeviceId: "SHANK",
        baseline: { angleVersion, thigh: { ...zero, offset: offsets.THIGH }, shank: { ...zero, offset: offsets.SHANK } } } });
    assert.ok(metrics.clinicalEligible);
    assert.equal(metrics.training.repetitions, 4);
    assert.equal(metrics.rom.value, 73.5);
    assert.equal(metrics.rom.peakFlexion, 82.7);
    assert.ok(Math.abs(cleanGravityTiltRomDeg! - metrics.rom.value) < .05);
    assert.deepEqual(metrics.warnings.map(w => w.code).sort(), ["SENSOR_DETACHED", "SIX_AXIS_DEGRADED", "ZERO_OFFSET_SUSPECT"]);
    assert.equal(metrics.warnings.find(w => w.code === "ZERO_OFFSET_SUSPECT")?.severity, "WATCH");
    const m = metrics.movementQuality;
    assert.ok(m?.zeroOffsetSuspect);
    assert.equal(m.signedRomDeg, 119.3);
    assert.equal(m.functionalMilestone.code, "FULL_DAILY_FUNCTION");
    assert.ok(m.smoothnessScore != null && m.smoothnessScore >= 85);
    const input = buildAiProviderEvidence({
      metrics, samples: evidencePairs(samples), targetFlexion: 110, surgicalSide: "LEFT",
      sessionStartedAt: new Date(data.startedAt), sessionEndedAt: new Date(data.endedAt), sessionStatus: "COMPLETED",
    });
    assert.deepEqual(input.metrics.movementQuality, m);
    const { report, recommendation } = buildDeterministicClinicalAnalysis(input);
    assert.match(report, /^【关节现在正不正常】.*\n【为什么会这样（常见原因与感受）】.*\n【现在大概能做什么】.*\n【在家怎么一步步调整动作】.*静止 2 秒.*\n【医护专业速览】.*全行程 119\.3°.*自动剔除/);
    assert.doesNotMatch(report.split("【医护专业速览】")[0], /P95|P05|ms|四元数|质量门/);
    assert.equal(recommendation.split("\n").length, 4);
    const evidence = evidencePairs(samples);
    assert.equal(evidence.length, 80);
    assert.ok(evidence.every(f => Date.parse(f.recordedAt) <= impact - 300 && !isCorruptSixAxisFrame(f)));
  });

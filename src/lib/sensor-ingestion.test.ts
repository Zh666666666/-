import assert from "node:assert/strict";
import test from "node:test";
import { poseIssue } from "./pose-consistency";
import { measurementVersion } from "./measurement-version";

import {
  alertCooldownMs,
  clinicalRecordIntervalMs,
  isClinicalKneeAngle,
  minimumClinicalConfidence,
  resolveTrustedClinicalPairAngle,
  shouldMaterializeClinicalRecord,
} from "./sensor-ingestion";

test("requires dual-sensor confidence for clinical knee records", () => {
  assert.equal(isClinicalKneeAngle(0.35), false);
  assert.equal(isClinicalKneeAngle(minimumClinicalConfidence), true);
  assert.equal(isClinicalKneeAngle(0.95), true);
  assert.equal(isClinicalKneeAngle(null), false);
  assert.equal(isClinicalKneeAngle(undefined), false);
});

test("throttles clinical records to one point per interval", () => {
  const startedAt = new Date("2026-07-13T10:00:00.000Z");

  assert.equal(shouldMaterializeClinicalRecord(startedAt, null), true);
  assert.equal(
    shouldMaterializeClinicalRecord(
      new Date(startedAt.getTime() + clinicalRecordIntervalMs - 1),
      startedAt,
    ),
    false,
  );
  assert.equal(
    shouldMaterializeClinicalRecord(
      new Date(startedAt.getTime() + clinicalRecordIntervalMs),
      startedAt,
    ),
    true,
  );
});

test("materializes an angle only from a calibrated synchronized hardware pair", () => {
  const current = {
    source: "HARDWARE",
    placement: "SHANK",
    deviceId: "device-shank",
    recordedAt: "2026-07-22T10:00:00.100Z",
    flexionAngle: 82,
    confidence: 0.92,
    kneeAngleMode: "DUAL_SENSOR",
  };
  const opposite = {
    source: "HARDWARE",
    placement: "THIGH",
    deviceId: "device-thigh",
    recordedAt: "2026-07-22T10:00:00.000Z",
    flexionAngle: 80,
    confidence: 0.9,
    kneeAngleMode: "DUAL_SENSOR",
  };
  const calibration = {
    quality: "GOOD",
    thighDeviceId: "device-thigh",
    shankDeviceId: "device-shank",
  };

  assert.equal(resolveTrustedClinicalPairAngle({ current, opposite, calibration, currentBindingMatches: true }), 81);
  assert.equal(resolveTrustedClinicalPairAngle({ current, opposite: { ...opposite, recordedAt: "2026-07-22T10:00:00.400Z" }, calibration, currentBindingMatches: true }), null);
  assert.equal(resolveTrustedClinicalPairAngle({ current, opposite, calibration: { ...calibration, quality: "FAIR" }, currentBindingMatches: true }), null);
  assert.equal(resolveTrustedClinicalPairAngle({ current, opposite, calibration, currentBindingMatches: false }), null);
});

test("keeps alert cooldown at thirty minutes", () => {
  assert.equal(alertCooldownMs, 30 * 60_000);
});

test("versioned single-point trends check both poses and use the later estimate", () => {
  const frame = {
    source: "HARDWARE", confidence: 0.99, kneeAngleMode: "DUAL_SENSOR",
    ...measurementVersion({ angleVersion: "pitch-difference-v1", zeroGeneration: "legacy",
      softwareZero: { roll: 0, pitch: 0, yaw: 170 } }),
    roll: 0, pitch: 0, yaw: 0,
  };
  const upper = { ...frame, deviceId: "t", placement: "THIGH", flexionAngle: 10, recordedAt: new Date(0) };
  const lower = { ...frame, deviceId: "s", placement: "SHANK", flexionAngle: 35, pitch: 35, recordedAt: new Date(30) };
  const options = { currentBindingMatches: true, calibration: { quality: "GOOD", thighDeviceId: "t", shankDeviceId: "s" } };
  assert.equal(resolveTrustedClinicalPairAngle({ ...options, current: upper, opposite: lower }), 35);
  assert.equal(resolveTrustedClinicalPairAngle({ ...options, current: lower, opposite: upper }), 35);
  for (const patch of [{ pitch: 0 }, { roll: null }, { angleVersion: undefined }, { zeroKey: "invalid" }]) {
    assert.equal(resolveTrustedClinicalPairAngle({ ...options, current: { ...lower, ...patch }, opposite: upper }), null);
  }
});

test("relative pose gate distinguishes sustained disagreement, spikes and common rotation", () => {
  const sensor = { angleVersion: "pitch-difference-v1", zeroKey: '["legacy",0,0,170]', roll: 20, pitch: 15, yaw: 20 };
  assert.equal(poseIssue([{ thigh: sensor, shank: { ...sensor, yaw: -340 }, flexionAngle: 0 }]), "POSE_INCOMPLETE");
  const check = (angles: number[]) => poseIssue(angles.map(flexionAngle => ({ thigh: sensor, shank: sensor, flexionAngle })));
  assert.equal(check([0, 0, 0]), null);
  assert.equal(check([0, 8, 8, 0]), null);
  assert.equal(check([0, 8, 8, 8, 0]), "POSE_DISAGREEMENT");
  assert.equal(check([8, 0, 8, 0, 8]), "POSE_DISAGREEMENT");
  assert.equal(check([0, 16, 0]), "POSE_DISAGREEMENT");
});

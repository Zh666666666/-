import assert from "node:assert/strict";
import test from "node:test";

import { calibration, motion } from "../../scripts/synthetic-motion";
import { addDemoCalibrationRecord, addDemoSensorSample, addDemoSensorSession,
  finishDemoSensorSession, getDemoDashboardData } from "./demo-store";
import { assessKneeRecord, serializeKneeRecord } from "./rehab";

const patientId = "demo-patient-1";

function countHardwareState() {
  const dashboard = getDemoDashboardData();
  return {
    records: dashboard.records.filter((record) => record.patientId === patientId && record.source === "HARDWARE").length,
    alerts: dashboard.alerts.filter((alert) => alert.patientId === patientId && alert.status !== "RESOLVED").length,
  };
}

test("a large provisional single-sensor backlog does not create clinical records or alerts", () => {
  const before = countHardwareState();
  const startedAt = Date.parse("2026-07-13T10:00:00.000Z");

  for (let index = 0; index < 781; index += 1) {
    const result = addDemoSensorSample({
      patientId,
      source: "HARDWARE",
      placement: "THIGH",
      recordedAt: new Date(startedAt + index * 500).toISOString(),
      pitch: 45,
      flexionAngle: 45,
      extensionAngle: -20,
      confidence: 0.35,
      raw: { kneeAngleMode: "SINGLE_SENSOR_PROVISIONAL" },
    });

    assert.equal(result.record, null);
    assert.equal(result.alert, null);
  }

  assert.deepEqual(countHardwareState(), before);
});

test("low instantaneous dual-sensor frames never trigger a session ROM alert", () => {
  const before = countHardwareState();
  const startedAt = Date.parse("2026-07-13T12:00:00.000Z");
  let createdRecords = 0;
  let createdAlerts = 0;

  for (let index = 0; index < 40; index += 1) {
    for (const [placement, deviceId, offset] of [
      ["THIGH", "demo-device-thigh", 0],
      ["SHANK", "demo-device-shank", 50],
    ] as const) {
      const result = addDemoSensorSample({
        patientId,
        deviceId,
        source: "HARDWARE",
        placement,
        recordedAt: new Date(startedAt + index * 500 + offset).toISOString(),
        flexionAngle: 65,
        signalStrength: index === 0 ? undefined : 0,
        extensionAngle: -20,
        confidence: 0.9,
        raw: { kneeAngleMode: "DUAL_SENSOR" },
      });

      if (result.record) {
        const record = result.record;
        assert.equal(record.activityFrequency, null);
        assert.equal(record.activityDuration, null);
        assert.equal(record.painScore, null);
        assert.equal(record.signalStrength, createdRecords === 0 ? null : 0);
        assert.deepEqual(serializeKneeRecord({ ...record, recordedAt: new Date(record.recordedAt) }), record);
        createdRecords += 1;
      }
      if (result.alert) createdAlerts += 1;
    }
  }

  assert.equal(createdRecords, 2);
  assert.equal(createdAlerts, 0);

  const after = countHardwareState();
  assert.equal(after.records - before.records, 2);
  assert.equal(after.alerts, before.alerts);
});

test("assessment skips missing metrics but evaluates measured zeros", () => {
  const record = { flexionAngle: 90, activityFrequency: null, activityDuration: null, painScore: null };
  assert.equal(assessKneeRecord(record), null);
  assert.equal(assessKneeRecord({ ...record, activityFrequency: 0 })?.type, "ACTIVITY_LOW");
  assert.equal(assessKneeRecord({ ...record, activityDuration: 0 })?.type, "DURATION_LOW");
  assert.equal(assessKneeRecord({ ...record, painScore: 7 })?.type, "PAIN_HIGH");
});

test("finishing a reverse-arrival demo upload evaluates at the latest capture", () => {
  const { id: sessionId } = addDemoSensorSession({ patientId });
  const angleVersion = "pitch-difference-v1";
  const side = { zeroGeneration: "legacy", offset: { roll: 0, pitch: 0, yaw: 0 } };
  addDemoCalibrationRecord({ patientId, sessionId, ...calibration, placementRevision: 1,
    baseline: { angleVersion, thigh: side, shank: side } });
  const frames = motion(10, 1).reverse();
  for (const frame of frames) {
    addDemoSensorSample({ ...frame, patientId, sessionId,
      raw: { angleVersion, zeroGeneration: "legacy", softwareZero: side.offset, kneeAngleMode: "DUAL_SENSOR" } });
  }
  finishDemoSensorSession(sessionId);
  const record = getDemoDashboardData().records.find(r => r.id === "training:" + sessionId);
  assert.equal(record?.recordedAt, frames[0].recordedAt);
  assert.equal(record?.activityFrequency, 1);
});

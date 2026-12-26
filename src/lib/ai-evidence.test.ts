import assert from "node:assert/strict";
import test from "node:test";

import { buildAiProviderEvidence, canAnalyzeSession, matchesAnalysisSession } from "./ai-evidence";
import { calculateRehabMetrics, evidencePairs } from "./rehab-metrics";
import { measurementVersion } from "./measurement-version";
import { liveGuidance } from "./training-guidance";
import { epoch, motion, calibration } from "../../scripts/synthetic-motion";

test("late reports cannot follow a patient or session switch", () => {
  const report = { patientId: "A", sessionId: "first" };
  assert.equal(matchesAnalysisSession(report, "A", "first"), true);
  assert.equal(matchesAnalysisSession(report, "B", "first"), false);
  assert.equal(matchesAnalysisSession(report, "A", "next"), false);
  assert.equal(matchesAnalysisSession({ patientId: "A" }, "A"), false);
});

const samples = motion(50);
const metrics = calculateRehabMetrics({ samples, clinicalRecords: [], calibration, now: new Date(epoch + 12010) });

test("reordered replay requires one algorithm and one matching zero per leg", () => {
  const angleVersion = "pitch-difference-v1";
  const thigh = { zeroGeneration: "a".repeat(36), offset: { roll: 1, pitch: 2, yaw: 3 } };
  const shank = { zeroGeneration: "b".repeat(36), offset: { roll: 4, pitch: 5, yaw: 6 } };
  const baseline = { angleVersion, thigh, shank };
  const versioned = samples.map(s => {
    const side = s.placement === "THIGH" ? thigh : shank;
    return { ...s, ...measurementVersion({ angleVersion, zeroGeneration: side.zeroGeneration, softwareZero: side.offset }) };
  });
  const evaluate = (frames: typeof versioned, record = baseline) => calculateRehabMetrics({
    samples: frames, clinicalRecords: [], calibration: { ...calibration, baseline: record }, now: new Date(epoch + 12010),
  });
  const good = evaluate([...versioned, ...versioned].reverse());
  const oneCycle = versioned.slice(0, 402);
  const interrupted = oneCycle.filter(s => Math.abs(Date.parse(s.recordedAt) - epoch - 2000) > 200);
  assert.equal(evaluate(oneCycle).training.repetitions, 1);
  assert.equal(evaluate(interrupted).training.repetitions, 0);
  assert.equal(evaluate(interrupted).risk.score, null);
  const noPose = versioned.map(s => ({ ...s, yaw: null }));
  for (const broken of [noPose, versioned.map(s => ({ ...s, pitch: 0, roll: 0 }))]) {
    const rejected = evaluate(broken);
    assert.equal(rejected.rom.value, null);
    assert.equal(rejected.training.repetitions, null);
    assert.equal(rejected.risk.score, null);
    assert.equal(canAnalyzeSession("COMPLETED", rejected), false);
    assert.deepEqual(evidencePairs(broken), []);
    assert.equal(liveGuidance(rejected, true, true).tone, "waiting");
  }
  assert.equal(evaluate(noPose).dataQuality.reasonCodes[0], "POSE_INCOMPLETE");
  const staleAngle = versioned.map(s => ({ ...s, flexionAngle: 0 }));
  const blocked = evaluate(staleAngle);
  assert.equal(blocked.dataQuality.reasonCodes[0], "POSE_DISAGREEMENT");
  assert.match(liveGuidance(blocked, true, true).title, /读数对不上/);
  const noRecord = calculateRehabMetrics({ samples: versioned, clinicalRecords: [], now: new Date(epoch + 12010) });
  assert.equal(noRecord.risk.score, null);
  assert.ok(noRecord.dataQuality.reasonCodes.includes("CALIBRATION_MISSING"));
  assert.equal(canAnalyzeSession("COMPLETED", good), true);
  assert.deepEqual(good.training, metrics.training);
  for (const patch of [{ angleVersion: "other" }, { zeroKey: "other" }, { zeroKey: undefined }]) {
    const mixed = [...versioned, { ...versioned[0], ...patch }].reverse();
    const result = evaluate(mixed);
    assert.equal(result.training.repetitions, null);
    assert.equal(result.rom.value, null);
    assert.equal(result.risk.score, null);
    assert.equal(result.dataQuality.measurementStatus, "SETUP_REQUIRED");
    assert.equal(canAnalyzeSession("COMPLETED", result), false);
    assert.deepEqual(evidencePairs(mixed), []);
  }
  const wrong = evaluate(versioned, { ...baseline, thigh: shank });
  assert.ok(wrong.dataQuality.reasonCodes.includes("BASELINE_CHANGED"));
  assert.equal(canAnalyzeSession("COMPLETED", wrong), false);
});

test("AI evidence uses whole pairs from both ends, never every other frame", () => {
  const selected = evidencePairs([...samples, ...samples].reverse());
  assert.equal(selected.length, 80);
  assert.equal(new Set(selected.map(s => s.id)).size, 80);
  assert.equal(selected[0].id, samples[0].id);
  assert.equal(selected.at(-1)?.id, samples.at(-1)?.id);
  for (let i = 0; i < 80; i += 2) {
    assert.equal(selected[i].placement, "THIGH");
    assert.equal(selected[i+1].placement, "SHANK");
    assert.equal(Date.parse(selected[i+1].recordedAt) - Date.parse(selected[i].recordedAt), 3);
  }
  assert.deepEqual(evidencePairs(samples.filter(s => s.placement === "THIGH")), []);
});

test("high quality score alone cannot authorize an analysis", () => {
  assert.equal(canAnalyzeSession("COMPLETED", metrics), true);
  assert.equal(canAnalyzeSession("ABORTED", metrics), false);
  const stale = calculateRehabMetrics({ samples, clinicalRecords: [], calibration, now: new Date(epoch + 60000) });
  assert.equal(canAnalyzeSession("ACTIVE", stale), false);
  const uncalibrated = calculateRehabMetrics({ samples, clinicalRecords: [], now: new Date(epoch + 12010) });
  assert.equal(canAnalyzeSession("ACTIVE", uncalibrated), false);
});

test("removes patient, device, session identifiers and absolute dates from provider evidence", () => {
  const evidence = buildAiProviderEvidence({
    targetFlexion: 110,
    surgicalSide: "LEFT",
    sessionStatus: "COMPLETED",
    sessionStartedAt: new Date("2026-07-24T10:00:00.000Z"),
    sessionEndedAt: new Date("2026-07-24T10:02:00.000Z"),
    metrics,
    samples: [{
      recordedAt: "2026-07-24T10:00:01.250Z",
      placement: "THIGH",
      roll: 1,
      pitch: 2,
      yaw: 3,
      ax: 0.1,
      ay: 0.2,
      az: 0.3,
      gx: 4,
      gy: 5,
      gz: 6,
      flexionAngle: 42,
    }],
  });

  assert.equal(evidence.session.durationSeconds, 120);
  assert.equal(evidence.rawEvidence[0].offsetSeconds, 1.25);
  assert.equal(evidence.rawEvidence[0].kneeAngle, 42);

  const serialized = JSON.stringify(evidence);
  assert.doesNotMatch(serialized, /patient-|device-|session-/i);
  assert.doesNotMatch(serialized, /2026-07-24/);
  assert.doesNotMatch(serialized, /recordedAt|startedAt|endedAt|generatedAt|2026-01-01/);
  assert.deepEqual(evidence.metrics.training, metrics.training);
  assert.deepEqual(evidence.metrics.rom, metrics.rom);
});

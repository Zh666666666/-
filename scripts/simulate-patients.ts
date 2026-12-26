import assert from "node:assert/strict";
import test from "node:test";
import { calculateRehabMetrics, sessionFlexionReview } from "../src/lib/rehab-metrics";
import type { KneeDataPoint, SensorSampleItem } from "../src/lib/rehab";
import { familyStatus, liveGuidance } from "../src/lib/training-guidance";
import { epoch, calibration, motion } from "./synthetic-motion";

const now = new Date(epoch + 12010);
function manual(i: number, angle = 110, painScore = 0): KneeDataPoint {
  return { id: "record-" + i, patientId: "sim", source: "MANUAL", flexionAngle: angle, painScore,
    recordedAt: new Date(epoch + i * 3600000).toISOString(), extensionAngle: 0,
    activityFrequency: 0, activityDuration: 0, batteryLevel: null, signalStrength: 0 };
}
function evaluate(clinicalRecords: KneeDataPoint[] = [], samples = motion()) {
  return calculateRehabMetrics({ samples, clinicalRecords, calibration, now });
}
function history(drop: number, spacing = 3) {
  return Array.from({ length: 6 }, (_, i) => manual((i - 5) * spacing, i < 3 ? 110 : 110 - drop));
}
function impact(patch: Partial<SensorSampleItem> = {}) {
  const s = motion();
  s[10].az = 0.2;
  Object.assign(s[12], { az: 3.1 }, patch);
  s[14].gx = 600;
  return s;
}
for (const pain of [0, 6, 7, 10]) test("manual pain " + pain, () => {
  const m = evaluate([manual(0, 110, pain)]);
  assert.equal(m.warnings.some(w => w.code === "PAIN_HIGH"), pain >= 7);
  assert.equal(m.risk.level, pain >= 7 ? "HIGH" : "STABLE");
});
for (const drop of [-10, 9, 10, 15]) test("manual trend " + drop, () => {
  const m = evaluate(history(drop));
  assert.equal(m.risk.level, drop >= 15 ? "HIGH" : drop >= 10 ? "WATCH" : "STABLE");
});
test("only the last six records determine time span", () => {
  assert.equal(evaluate([manual(-72), ...history(20, 1)]).trend.changeDegrees, null);
});
for (const patch of [{ patientId: "other" }, { recordedAt: new Date(epoch + 60000).toISOString() },
  { source: "HARDWARE" as const }]) test("ignore unrelated record " + JSON.stringify(patch), () => {
  assert.equal(evaluate([{ ...manual(0, 50, 9), ...patch }]).warnings.length, 0);
});
for (const patch of [{ deviceId: "replacement" }, { sessionId: "other" }, { patientId: "other" },
  { placementRevision: 3 }]) test("reject stitched impact " + JSON.stringify(patch), () => {
  assert.ok(!evaluate([], impact(patch)).warnings.some(w => w.code === "POSSIBLE_FALL_IMPACT"));
});
test("impact review across rates: positive, missing, reversed and simultaneous signals", () => {
  let hits = 0, missed = 0, correctRejects = 0, falseAlerts = 0;
  for (const hz of [10, 20, 50]) {
    for (const seed of [1, 2, 3, 4]) {
      for (const kind of ["impact", "same-frame", "normal", "missing", "reversed", "same-time", "tied-rotation", "timeout"]) {
        const samples = motion(hz, 3, 110, seed);
        const i = 2 * hz + seed;
        const [a, b, c] = [samples[i], samples[i+2], samples[i+4]];
        if (kind !== "normal") {
          a.az = 0.3;
          b.az = 3.2;
          c.gx = 600;
          if (kind === "missing") b.az = 1;
          if (kind === "reversed") [a.az, b.az] = [b.az, a.az];
          if (kind === "same-time") b.recordedAt = a.recordedAt;
          if (kind === "same-frame") { b.gx = 600; c.gx = 0; }
          if (kind === "tied-rotation") c.recordedAt = b.recordedAt;
          if (kind === "timeout") c.recordedAt = new Date(Date.parse(a.recordedAt) + 1201).toISOString();
        }
        const warned = evaluate([], samples).warnings.some(w => w.code === "POSSIBLE_FALL_IMPACT");
        if (kind === "impact" || kind === "same-frame") {
          if (warned) hits++; else missed++;
        } else if (warned) falseAlerts++;
        else correctRejects++;
      }
    }
  }
  assert.deepEqual({ hits, missed, correctRejects, falseAlerts }, { hits: 24, missed: 0, correctRejects: 72, falseAlerts: 0 });
});
test("valid impact is a review signal", () => {
  const m = evaluate([], impact());
  assert.equal(m.risk.level, "HIGH");
  assert.ok(m.warnings.some(w => w.code === "POSSIBLE_FALL_IMPACT" && w.requiresHumanConfirmation));
});
test("technical failure alone does not score patient risk", () => {
  const m = evaluate([], motion().filter(s => s.placement === "THIGH"));
  assert.equal(m.risk.score, null);
  assert.equal(m.warnings.length, 0);
});
test("low peak requires review", () => {
  const m = evaluate([], motion(20, 3, 60));
  assert.ok(sessionFlexionReview(m));
  assert.equal(m.risk.level, "WATCH");
  assert.equal(familyStatus(m), "NEEDS_ATTENTION");
  assert.equal(liveGuidance(m, true, true).tone, "review");
});

test("offline and aborted sessions never imply normal", () => {
  const m = evaluate();
  assert.equal(liveGuidance(m, false, true).tone, "waiting");
  assert.equal(familyStatus(m, true), "INSUFFICIENT_DATA");
  assert.equal(familyStatus(m), "NORMAL");
  assert.equal(liveGuidance(m, true, true).tone, "stable");
});
test("manual warning survives sensor outage", () => {
  const m = calculateRehabMetrics({ samples: [], clinicalRecords: [manual(0, 110, 8)], patientId: "sim", now });
  assert.equal(m.risk.score, null);
  assert.equal(familyStatus(m), "NEEDS_ATTENTION");
  assert.equal(liveGuidance(m, false, false).tone, "urgent");
});
test("impact takes precedence without hiding pain", () => {
  const m = evaluate([manual(0, 110, 8)], impact());
  const prompt = liveGuidance(m, false, true);
  assert.match(prompt.title, /安全/);
  assert.match(prompt.detail, /疼痛/);
  assert.match(prompt.detail, /未同步/);
  assert.equal(familyStatus(m, true), "NEEDS_ATTENTION");
});
test("watch trend is not displayed as stable", () => {
  const m = evaluate(history(10));
  assert.equal(familyStatus(m), "NEEDS_ATTENTION");
  assert.equal(liveGuidance(m, true, true).tone, "review");
});
test("future data cannot produce a current assessment", () => {
  const s = motion();
  s.at(-1)!.recordedAt = new Date(epoch + 20000).toISOString();
  const m = evaluate([], s);
  assert.equal(m.risk.score, null);
  assert.equal(liveGuidance(m, true, true).tone, "waiting");
});

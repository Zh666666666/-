import test from "node:test";
import assert from "node:assert/strict";
import { advanceCoachRep, buildStageExercisePlan, initialCoachState, rehabPrescriptionPayloadSchema } from "./rehab-coach";
import { isSpeechSupported, speakChinese, stopSpeech } from "./speech";

test("分期按北京时间的手术日及第 14、15、42、43 天切换", () => {
  for (const day of [0, 14, 15, 42, 43, 120]) {
    const plan = buildStageExercisePlan("2026-01-01", 100, null, new Date(Date.UTC(2026, 0, day, 16)));
    assert.equal(plan.days, day);
    assert.equal(plan.stage, day < 15 ? "EARLY" : day < 43 ? "INTERMEDIATE" : "ADVANCED");
    assert.equal(plan.exercises.length, 3);
    assert.equal(plan.exercises.find(item => item.sensorGuided)?.targetAngleDeg, 100);
  }
  assert.throws(() => buildStageExercisePlan("2026-01-02", 90, null, "2026-01-01"));
});

test("护士可覆盖阶段、角度、动作、痛阈和备注，不能放宽安全上限", () => {
  const rx = rehabPrescriptionPayloadSchema.parse({
    customTargetFlexion: 80, stageOverride: "EARLY", stopPainThreshold: 5,
    dailyExercises: [{ id: "slide", holdSeconds: 4, targetReps: 2 }], note: "休息",
  });
  const plan = buildStageExercisePlan("2026-01-01", 110, rx, "2026-03-01");
  assert.equal(plan.stage, "EARLY");
  assert.equal(plan.stopPainThreshold, 5);
  assert.equal(plan.note, "休息");
  assert.deepEqual(plan.exercises.map(e => [e.id, e.targetAngleDeg, e.holdSeconds, e.targetReps]), [["slide", 80, 4, 2]]);
  for (const bad of [{ stopPainThreshold: 8 }, { dailyExercises: [] }, { dailyExercises: [{ id: "other" }] },
    { customTargetFlexion: 180 }, { stageOverride: "OTHER" }, { note: "ok", patientId: "p" }])
    assert.equal(rehabPrescriptionPayloadSchema.safeParse(bad).success, false);
});

test("牵伸必须连续达标，回落到 25 度仅计一次", () => {
  const exercise = { targetAngleDeg: 90, holdSeconds: 5, targetReps: 3 };
  let state = initialCoachState;
  const frame = (angle: number, time: number) => state = advanceCoachRep(state, angle, time, exercise);
  assert.equal(frame(25, 0).phase, "READY");
  assert.equal(frame(26, 1).phase, "BENDING");
  assert.equal(frame(85, 100).phase, "HOLDING");
  assert.equal(frame(86, 1100).remaining, 4);
  assert.equal(frame(86, 1200).cue, "");
  assert.equal(frame(84, 4000).phase, "BENDING");
  assert.equal(frame(85, 5000).remaining, 5);
  assert.equal(frame(85, 9999).phase, "HOLDING");
  assert.equal(frame(85, 10000).phase, "RETURNING");
  assert.equal(frame(26, 11000).reps, 0);
  assert.match(frame(25, 12000).cue, /第1次/);
  assert.equal(frame(20, 13000).reps, 1);
  frame(90, 14000);
  assert.equal(frame(NaN, 15000).phase, "READY");
  assert.equal(frame(90, 20000).remaining, 5);
  assert.equal(initialCoachState.reps, 0);
});

test("无语音引擎时静默结束", () => {
  assert.equal(isSpeechSupported(), false);
  let ended = false;
  speakChinese("测试", () => { ended = true; });
  stopSpeech();
  assert.ok(ended);
});

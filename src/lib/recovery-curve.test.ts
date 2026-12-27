import assert from "node:assert/strict";
import test from "node:test";
import { evaluateRecoveryCurve } from "./recovery-curve";

const surgery = "2026-01-01";
const date = (day: number) => new Date(Date.parse(surgery) + day * 86400000);
const sample = (day: number, flexionAngle: number, extensionAngle = 0) =>
  ({ recordedAt: date(day).toISOString(), flexionAngle, extensionAngle });
const check = (day: number, angle: number, extension = 0) =>
  evaluateRecoveryCurve(surgery, [sample(day, angle, extension)], date(day));

test("calendar days, pre-op and weekly reference ranges", () => {
  assert.equal(check(-1, 80).status, "PRE_OP");
  assert.equal(evaluateRecoveryCurve(surgery, [], new Date("2026-01-01T16:00Z")).postOpDay, 1);
  const result = evaluateRecoveryCurve(surgery, [], date(21));
  assert.equal(result.status, null);
  assert.equal(result.postOpWeek, 3);
  assert.deepEqual(result.points.map(p => p.band), [[60,85],[60,85],[85,105],[90,110],[95,115],
    [100,117.5],[105,120],[107.5,122.5], ...Array(5).fill([110,125])]);
});

test("stiffness thresholds and intervention window", () => {
  assert.equal(check(20, 89, 11).status, "LAGGING");
  assert.equal(check(21, 90, 5).status, "ON_TRACK");
  assert.equal(check(21, 90, 10).status, "LAGGING");
  assert.equal(check(21, 111).status, "AHEAD");
  assert.equal(check(21, 89).status, "STIFFNESS_RISK");
  assert.match(check(42, 110, 11).warning!, /黄金 6 周.*医护/);
  assert.doesNotMatch(check(43, 89).warning!, /黄金/);
  assert.equal(check(90, 89).status, "STIFFNESS_RISK");
});

test("exclude pre-op and future values, retain each observation in chronological order", () => {
  const result = evaluateRecoveryCurve(surgery, [sample(50, 50), sample(14, 90), sample(-1, 30), sample(7, 65)], date(40));
  assert.deepEqual(result.points.flatMap(p => p.flexion ?? []), [65, 90]);
  assert.equal(result.status, "ON_TRACK");
});

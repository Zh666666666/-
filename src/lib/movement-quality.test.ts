import assert from "node:assert/strict";
import test from "node:test";
import { calculateMovementQuality } from "./movement-quality";

function pairs(angles: number[], interval = 500) {
  return angles.map((pitch, i) => ({
    at: 1700000000000 + i * interval, flexionAngle: Math.abs(pitch),
    thigh: { roll: 0, pitch: 0 }, shank: { roll: 0, pitch },
  }));
}

test("signed motion wraps relative pitch and tolerates either mounting direction", () => {
  for (const sign of [1, -1]) {
    const input = pairs([-20, -20, 0, 30, 70, 100, 100, 40, -20, -20].map(x => sign * x));
    for (const p of input) {
      p.thigh.pitch = sign * 170;
      p.shank.pitch = (p.shank.pitch + p.thigh.pitch + 540) % 360 - 180;
    }
    const m = calculateMovementQuality(input)!;
    assert.equal(m.zeroOffsetSuspect, true);
    assert.equal(m.zeroOffsetEstimatedDeg, 20);
    assert.equal(m.signedRomDeg, 120);
    assert.equal(m.cycles.length, 1);
    assert.equal(m.cycles[0].peakAngleDeg, 120);
    assert.equal(m.cycles[0].endExtensionDeg, 0);
  }
});

test("offset requires both zero crossings and a material difference in spans", () => {
  assert.equal(calculateMovementQuality(pairs([-12,-12,0,12,12]), 12)?.zeroOffsetSuspect, true);
  assert.equal(calculateMovementQuality(pairs([-12,-12,0,12,12]), 13)?.zeroOffsetSuspect, false);
  assert.equal(calculateMovementQuality(pairs([-11,-11,0,50,50]), 10)?.zeroOffsetSuspect, false);
});

test("relative seconds, continuous peak hold and speeds exclude the plateau", () => {
  const m = calculateMovementQuality(pairs([0,0,20,40,60,80,85,85,85,85,80,60,40,20,0]))!;
  assert.deepEqual(m.cycles, [{
    index: 1, startSeconds: .5, peakSeconds: 3, endSeconds: 7, peakAngleDeg: 85,
    endExtensionDeg: 0, peakHoldSeconds: 2.5, avgFlexionSpeedDps: 40,
    avgExtensionSpeedDps: 40, velocityReversals: 0,
  }]);
  assert.equal(m.meanPeakHoldSeconds, 2.5);
  assert.equal(m.smoothnessScore, 100);
  assert.equal(m.progressionTrend, "INSUFFICIENT");
  assert.doesNotMatch(JSON.stringify(m), /1700000000000|thigh|shank/);
});

test("no bridging across breaks or invented scores for missing or partial cycles", () => {
  assert.equal(calculateMovementQuality([]), null);
  const input = pairs([0,0,35,35,25]);
  assert.equal(calculateMovementQuality(input)?.cycles.length, 1);
  assert.equal(calculateMovementQuality(input, undefined, new Set([4]))?.cycles.length, 0);
  assert.equal(calculateMovementQuality(input.slice(0,4))?.smoothnessScore, null);
  input[4].at += 5000;
  assert.equal(calculateMovementQuality(input)?.meanExtensionSpeedDps, null);
});

test("backtracking and excessive speed lower smoothness", () => {
  const angles = [0,0,30,26,22,55,55,30,35,0];
  const slow = calculateMovementQuality(pairs(angles))!;
  const fast = calculateMovementQuality(pairs(angles, 100))!;
  assert.equal(slow.cycles[0].velocityReversals, 2);
  assert.equal(fast.excessiveSpeed, true);
  assert.ok(fast.smoothnessScore! < slow.smoothnessScore! && slow.smoothnessScore! < 100);
});

test("early and late peaks determine progression, robust peak determines milestone", () => {
  const sequence = (...peaks: number[]) => calculateMovementQuality(pairs(peaks.flatMap(x => [0,0,x,x,0])))!;
  assert.equal(sequence(60,70,80).progressionTrend, "IMPROVING");
  assert.equal(sequence(80,70,60).progressionTrend, "FATIGUING");
  assert.equal(sequence(80,70,81).progressionTrend, "STEADY");
  for (const [angle, code] of [[64, "EARLY_PROTECTION"], [65, "LEVEL_WALKING"], [90, "STAIRS_AND_CHAIR"], [110, "FULL_DAILY_FUNCTION"]] as const) {
    assert.equal(sequence(angle).functionalMilestone.code, code);
  }
});

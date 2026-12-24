import assert from "node:assert/strict";
import test from "node:test";
import { Quaternion, Vector3 } from "three";
import { estimateOffset } from "./bt50-offset";

// Synthetic offline replay. Only callback timestamps and poses reach the matcher.
const axis = new Vector3(0, 1, 0);
const pose = (degrees: number) =>
  new Quaternion().setFromAxisAngle(axis, degrees * Math.PI / 180);
const step = 50;
const rigid = (delay: number) => Array.from({ length: 120 }, (_, i) => ({
  at: i * step + delay,
  pose: pose(45 * Math.sin(i * step / 400)),
}));
const fixedLag = estimateOffset(rigid(0), rigid(40));
type Reading = ReturnType<typeof rigid>[number];

function angle(upper: Reading, lower: Reading[], lag: number | null) {
  if (lag === null) return null;
  const target = upper.at + lag;
  const index = lower.findIndex(p => p.at >= target);
  if (index < 0) return null;
  const right = lower[index];
  if (right.at === target) return { degrees: upper.pose.angleTo(right.pose) * 180 / Math.PI, interpolated: false };
  const left = lower[index - 1];
  if (!left || right.at - left.at > 200) return null;
  const fraction = (target - left.at) / (right.at - left.at);
  const aligned = left.pose.clone().slerp(right.pose, fraction);
  return { degrees: upper.pose.angleTo(aligned) * 180 / Math.PI, interpolated: true };
}

const bend = (t: number) => 50 + 35 * Math.sin(t * Math.PI / 1000);
const thigh = (t: number) => 10 * Math.sin(t / 500);
type Delay = (t: number) => number;
const unchanged: Delay = () => 0;
// Return gradually to preserve callback order.
const jump: Delay = t => t < 2000 ? 0 : Math.max(0, Math.min(250, (7000 - t) / 4));
const drift: Delay = t => Math.max(0, Math.min(200, (t - 2000) / 20));

function replay(lowerDelay: Delay, upperDelay = unchanged, lag = fixedLag) {
  const times = Array.from({ length: 180 }, (_, i) => i * step);
  // 50 Hz, phase +5 ms. Include one preceding sample to bracket t=0.
  const lowerTimes = Array.from({ length: 451 }, (_, i) => (i - 1) * 20 + 5);
  const lower = lowerTimes.map(t => ({
    at: t + 40 + lowerDelay(t), pose: pose(thigh(t) + bend(t)),
  }));
  return times.map(t => {
    const measured = angle({ at: t + upperDelay(t), pose: pose(thigh(t)) }, lower, lag);
    return measured === null ? null : {
      error: Math.abs(measured.degrees - bend(t)), interpolated: measured.interpolated,
    };
  });
}

function report(name: string, errors: ReturnType<typeof replay>, start = 0, end = 9000) {
  const window = errors.slice(start / step, end / step);
  const paired = window.filter(e => e !== null);
  assert.ok(paired.every(p => Number.isFinite(p.error)));
  const interpolated = paired.filter(p => p.interpolated).length;
  const outside = paired.filter(p => p.error > 3).length;
  const worst = paired.length ? Math.max(...paired.map(p => p.error)) : null;
  const percent = (n: number, total: number) => (100 * n / total).toFixed(2) + "%";
  console.log(name, "可配对覆盖率", percent(paired.length, window.length),
    paired.length + "/" + window.length, "slerp", interpolated, "不可判定帧", window.length - paired.length,
    "配对中超3度比例", paired.length ? percent(outside, paired.length) : "不可判定",
    "最差角度误差", worst === null ? "不可判定" : worst.toFixed(3) + "°");
  return { interpolated, paired: paired.length, missing: window.length - paired.length, outside, worst };
}

function assertInterpolated(result: ReturnType<typeof report>, missing = 0) {
  assert.equal(result.missing, missing);
  assert.equal(result.interpolated, result.paired);
  // Brackets crossing the slope changes at 6000/7000 ms include varying delay.
  assert.ok(result.worst !== null && result.worst < 0.2);
}

test("固定校时后，无变化和共同延迟保持相对角度", () => {
  assert.equal(fixedLag, 40);
  assertInterpolated(report("无变化", replay(unchanged)));
  const common = replay(jump, jump);
  // At t=2000 the shifted target (2250) lies between 1985 and 2255, excluding fixed lag.
  assert.equal(common[2000 / step], null);
  assertInterpolated(report("共同延迟", common), 1);
});

test("小腿单侧突变导致缺口和错配，延迟恢复后重新准确", () => {
  const errors = replay(jump);
  assert.equal(report("小腿突变缺口", errors, 2000, 2300).worst, null);
  const changed = report("小腿突变", errors, 2000, 6000);
  assert.equal(changed.missing, 6);
  assert.ok(changed.outside > 0);
  assertInterpolated(report("小腿恢复后", errors, 7000));
});

test("大腿突变跳过部分目标时刻，小腿连续时仍可配对但超差", () => {
  const errors = replay(unchanged, jump);
  const changed = report("大腿突变", errors, 2000, 6000);
  assert.equal(changed.missing, 0);
  assert.ok(changed.outside > 0);
  assertInterpolated(report("大腿恢复后", errors, 7000));
});

test("单侧缓慢变化时，完全覆盖仍可超差，大腿延迟会使尾部目标越界", () => {
  const upper = replay(unchanged, drift);
  for (const [name, errors] of [["小腿缓变", replay(drift)], ["大腿缓变", upper]] as const) {
    const result = report(name, errors, 2000, 6000);
    assert.equal(result.missing, 0);
    assert.ok(result.outside > 0);
  }
  assert.equal(report("大腿缓变尾部", upper, 8800).missing, 4);
  assert.notEqual(upper[8750 / step], null);
});

test("静止校时不可判定时不回填真实时差", () => {
  const still = rigid(0).map(({ at }) => ({ at, pose: pose(0) }));
  const lag = estimateOffset(still, still.map(p => ({ ...p, at: p.at + 40 })));
  assert.equal(lag, null);
  assert.equal(report("校时失败", replay(unchanged, unchanged, lag)).worst, null);
});

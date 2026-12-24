import assert from "node:assert/strict";
import test from "node:test";
import { Euler, Quaternion } from "three";
import { poseIssue } from "../src/lib/pose-consistency";
import { buildSynchronizedPairs } from "../src/lib/rehab-metrics";
import type { SensorSampleItem } from "../src/lib/rehab";
import { epoch, motion } from "./synthetic-motion";

// Offline fixtures only. The synthetic gateway envelope satisfies the pairing filter.
const templates = motion(20, 0);
const degrees = 180 / Math.PI;
type Motion = (seconds: number, shank: boolean) => [roll: number, pitch: number, yaw: number];

function replay(move: Motion, seconds: number, rates = [20, 20], phase = 0, noise = 0, seed = 0, zeroPitch = 0) {
  let state = seed;
  function random() {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 2 ** 32;
  }
  const perturb = () => noise * (2 * random() - 1);
  const samples: SensorSampleItem[] = [];
  for (const [side, hz] of rates.entries()) {
    for (let i = 0; i <= seconds * hz; i++) {
      const ms = i * 1000 / hz + side * phase;
      const [roll, pitch, yaw] = move(ms / 1000, side === 1);
      const jitter = seed ? Math.floor(random() * 9) : 0;
      const id = "sim-" + side + "-" + i;
      samples.push({
        ...templates[side], id, gatewaySampleId: id, captureSequence: i + 1,
        angleVersion: "pitch-difference-v1", zeroKey: JSON.stringify(["legacy", 0, zeroPitch, 0]),
        recordedAt: new Date(epoch + ms + jitter).toISOString(),
        roll: roll + perturb(), pitch: pitch + perturb(), yaw: yaw + perturb(),
      });
    }
  }
  samples.sort((a, b) => a.recordedAt.localeCompare(b.recordedAt));
  // Estimate on arrival from the latest peer, before mutual-nearest pairing.
  const latest = new Map<string, number>();
  for (const sample of samples) {
    latest.set(sample.placement, sample.pitch!);
    sample.clinicalEligible = latest.size === 2;
    sample.flexionAngle = sample.clinicalEligible
      ? Math.abs(latest.get("THIGH")! - latest.get("SHANK")!) : null;
  }
  const pairs = buildSynchronizedPairs(samples);
  assert.ok(pairs.length >= seconds * 15, "同步帧不足");
  return pairs;
}

// Both sensors share a zero, so their relative reference is identity.
function orientation(s: SensorSampleItem) {
  const [, , zeroPitch] = JSON.parse(s.zeroKey!);
  return new Quaternion().setFromEuler(new Euler(s.roll! / degrees, (s.pitch! + zeroPitch) / degrees, s.yaw! / degrees, "ZYX"));
}

function maxDifference(pairs: ReturnType<typeof replay>) {
  return Math.max(...pairs.map(({ thigh, shank, flexionAngle }) =>
    Math.abs(orientation(thigh).angleTo(orientation(shank)) * degrees - flexionAngle)));
}

test("纯屈伸误拒矩阵（每段 12 秒，三轴独立均匀噪声，回调抖动 0–8 ms）", () => {
  const bend: Motion = (t, shank) => {
    const common = 10 * Math.sin(Math.PI * t);
    return [0, common + (shank ? 40 * (1 - Math.cos(Math.PI * t / 2)) : 0), 0];
  };
  const trials = 20;
  const rows = [];
  for (const rates of [[20, 20], [20, 50], [50, 20]]) {
    for (const phase of [0, 7, 19]) {
      for (const noise of [0, 1, 2, 3, 4]) {
        let rejected = 0, max = 0;
        for (let seed = 1; seed <= trials; seed++) {
          const pairs = replay(bend, 12, rates, phase, noise, seed, -40);
          const issue = poseIssue(pairs);
          if (issue !== null) {
            assert.equal(issue, "POSE_DISAGREEMENT");
            rejected++;
          }
          max = Math.max(max, maxDifference(pairs));
        }
        rows.push({ 大腿小腿Hz: rates.join("/"), 相位ms: phase, "噪声±°": noise,
          误拒段数: rejected, 总段数: trials, 误拒率: rejected * 100 / trials + "%", "最大差°": max.toFixed(3) });
        if (noise === 0) assert.equal(rejected, 0);
        assert.ok(Number.isFinite(max));
      }
    }
  }
  console.table(rows);
  assert.ok(rows.some(row => row["噪声±°"] >= 3 && row.误拒段数 > 0), "高噪声应触发 POSE_DISAGREEMENT");
  const count = rows.reduce((sum, row) => sum + row.误拒段数, 0);
  const total = trials * rows.length;
  console.log("合计误拒 %d/%d (%s%%)", count, total, (100 * count / total).toFixed(2));
});

test("检出与盲区（同步 20 Hz，无噪声或抖动，单侧运动）", () => {
  const rows: { 场景: string; 秒: number; 帧对: number; "最大差°": string; 结果: string }[] = [];
  function check(name: string, seconds: number, move: Motion, expected: "检出" | "窗口内漏拒" | "几何盲区") {
    const pairs = replay((t, shank) => shank ? move(t, true) : [0, 0, 0], seconds);
    const issue = poseIssue(pairs);
    const max = maxDifference(pairs);
    assert.equal(issue, expected === "检出" ? "POSE_DISAGREEMENT" : null, name);
    assert.ok(expected === "检出" ? max > 6 : max > 0 && max < 6, name);
    rows.push({ 场景: name, 秒: seconds, 帧对: pairs.length, "最大差°": max.toFixed(3), 结果: expected });
    return max;
  }
  const wave = (t: number) => Math.sin(Math.PI * t / 2);
  check("纯侧摆 20°", 4, t => [20 * wave(t), 0, 0], "检出");
  check("纯扭转 20°", 4, t => [0, 0, 20 * wave(t)], "检出");
  check("偏航 0.3°/s", 16, t => [0, 0, t * 0.3], "窗口内漏拒");
  check("偏航 2°/s", 16, t => [0, 0, t * 2], "检出");
  check("偏航 0.3°/s", 24, t => [0, 0, t * 0.3], "检出");
  for (const angle of [15, 20]) {
    // Orthogonal rotations: cos(change/2) = cos(45°) cos(angle/2).
    const predicted = 2 * degrees * Math.acos(Math.SQRT1_2 * Math.cos(angle / (2 * degrees))) - 90;
    for (const axis of ["侧摆", "扭转"]) {
      const max = check("屈伸 90° + " + axis + angle + "°", 4, t =>
        axis === "侧摆" ? [angle * wave(t), 90, 0] : [0, 90, angle * wave(t)], "几何盲区");
      assert.ok(Math.abs(max - predicted) < 1e-8);
    }
  }
  console.table(rows);
});

test("双侧缺少归零和三轴缺失、正负越界返回准确错误码", () => {
  const pairs = replay(() => [0, 0, 0], 1);
  assert.equal(poseIssue(pairs), null);
  for (const side of ["thigh", "shank"] as const) {
    const missing = structuredClone(pairs);
    delete missing[0][side].zeroKey;
    assert.equal(poseIssue(missing), "POSE_ZERO_REQUIRED", side);
    for (const axis of ["roll", "pitch", "yaw"] as const) {
      for (const value of [null, -180.01, 180.01]) {
        const invalid = structuredClone(pairs);
        invalid[5][side][axis] = value;
        assert.equal(poseIssue(invalid), "POSE_INCOMPLETE", [side, axis, String(value)].join("/"));
      }
    }
  }
});

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { Quaternion, Vector3 } from "three";
import { estimateOffset } from "./bt50-offset";
import { baseline, poseSamples } from "./pose-samples";
import { epoch, calibration } from "./synthetic-motion";
import { buildSynchronizedPairs, calculateRehabMetrics } from "../src/lib/rehab-metrics";
import type { SensorSampleItem } from "../src/lib/rehab";

const rates = [[10,50], [50,10], [20,50], [50,20], [20,20]];
const at = (s: SensorSampleItem) => Date.parse(s.recordedAt) - epoch;

function gateway(runs: SensorSampleItem[][]) {
  const dir = mkdtempSync(join(tmpdir(), "bt50-lag-"));
  try {
    const src = "mobile-gateway-android/app/src/main/java/cn/tkarehab/gateway/";
    execFileSync("javac", ["-d", dir, "scripts/CallbackReplay.java",
      ...["MotionWindow", "MotionShadow", "KneeAngleCalculator"].map(name => src + name + ".java")]);
    const lines = runs.flatMap(samples => ["reset", ...samples.map(s => [s.placement, at(s), s.pitch].join(" "))]);
    const results = execFileSync("java", ["-cp", dir, "cn.tkarehab.gateway.CallbackReplay"], {
      encoding: "utf8", input: lines.join("\n"), maxBuffer: 8 * 1024 * 1024,
    }).trim().split(/\r?\n/);
    let cursor = 0;
    for (const samples of runs) {
      for (const s of samples) {
        const result = results[cursor++];
        if (result === "single") {
          s.clinicalEligible = false;
          s.kneeAngleMode = "SINGLE_SENSOR_PROVISIONAL";
          s.confidence = 0.35;
          s.flexionAngle = Math.abs(s.pitch!);
        } else {
          [s.flexionAngle, s.confidence] = result.split(" ").map(Number);
        }
      }
    }
    assert.equal(cursor, results.length);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

// A separate six-second rigid calibration, with no bends or training samples.
function rigid(hz: number, phase: number, delay: number, noise: number) {
  const axis = new Vector3(0, 1, 0);
  return Array.from({ length: hz * 6 }, (_, i) => {
    const ms = phase + i * (1000 / hz);
    const deg = 45 * Math.sin(ms / 400) + noise * Math.sin(i * 13 + phase);
    return { at: ms + delay, pose: new Quaternion().setFromAxisAngle(axis, deg * Math.PI / 180) };
  });
}

// Offline, single-axis only. Resolve the thigh pitch at each shank capture;
// no extrapolation beyond available brackets or across a missing stretch.
function correctedPitch(samples: SensorSampleItem[], lag: number | null) {
  const thigh = samples.filter(s => s.placement === "THIGH");
  let j = 0;
  return (s: SensorSampleItem) => {
    if (lag === null || !thigh.length) return null;
    const t = at(s) - lag;
    while (j + 1 < thigh.length && at(thigh[j + 1]) <= t) j++;
    const a = thigh[j], b = thigh[j + 1];
    if (at(a) === t) return Math.abs(s.pitch! - a.pitch!);
    if (t < at(a) || !b || at(b) - at(a) > 200) return null;
    const fraction = (t - at(a)) / (at(b) - at(a));
    return Math.abs(s.pitch! - (a.pitch! + fraction * (b.pitch! - a.pitch!)));
  };
}

function counter() {
  let n = 0, outside = 0, worst = 0;
  return {
    add(error: number) {
      assert.ok(Number.isFinite(error));
      n++;
      if (error > 3) outside++;
      worst = Math.max(worst, error);
    },
    report: () => ({ n, outside, worst: +worst.toFixed(3) }),
  };
}

test("compare Java callbacks, full Web pairing and independent offline alignment", () => {
  const runs = [-100, 0, 100].flatMap(lag => rates.flatMap(([upper, lower]) =>
    [0, 0.5].flatMap(noise => [0, 7, 13, 29, 41].map(phase => ({
      upper, lower, phase, noise, lag, samples: poseSamples(upper, lower, phase, noise, "fixed-delay", lag),
    })))));
  gateway(runs.map(r => r.samples));
  for (const delay of [-100, 0, 100]) {
    const app = counter(), web = counter(), corrected = counter();
    let calibrated = 0, passed = 0, worstLag = 0;
    for (const { upper, lower, phase, noise, samples } of runs.filter(r => r.lag === delay)) {
      const lag = estimateOffset(rigid(upper, 0, Math.max(0, -delay), noise),
        rigid(lower, phase, Math.max(0, delay), noise));
      if (lag !== null) {
        calibrated++;
        worstLag = Math.max(worstLag, Math.abs(lag - delay));
      }
      const correct = correctedPitch(samples, lag);
      const metrics = calculateRehabMetrics({ samples, calibration: { ...calibration, baseline },
        clinicalRecords: [], now: new Date(epoch + 16300) });
      const pairs = buildSynchronizedPairs(samples);
      assert.equal(pairs.length, metrics.dataQuality.synchronizedPairs);
      if (metrics.training.repetitions === 4 && Math.abs((metrics.rom.value ?? 0) - 95) <= 3) passed++;
      const truth = (s: SensorSampleItem) => {
        const seconds = (s.captureSequence! - 1) / lower + phase / 1000;
        return 95 * (1 - Math.cos(seconds * Math.PI / 2)) / 2;
      };
      for (const s of samples) {
        if (s.placement === "SHANK" && s.clinicalEligible) app.add(Math.abs(s.flexionAngle! - truth(s)));
      }
      for (const pair of pairs) {
        const reference = truth(pair.shank);
        web.add(Math.abs(pair.flexionAngle - reference));
        const angle = correct(pair.shank);
        if (angle !== null) corrected.add(Math.abs(angle - reference));
      }
    }
    console.log({ delay, calibrated, worstLag, passed, app: app.report(), web: web.report(), corrected: corrected.report() });
    assert.ok(web.report().n > 10000 && app.report().n >= web.report().n);
    assert.ok(worstLag <= 5 && calibrated === 50);
    assert.ok(corrected.report().n >= web.report().n * 0.98);
    assert.equal(corrected.report().outside, 0);
    assert.equal(passed, 50);
    assert.ok(web.report().worst <= (delay ? 13 : 3.2));
    assert.ok(app.report().worst <= 20);
  }
});

test("missing timing evidence, missing brackets and gaps never invent angles", () => {
  const frames = poseSamples(10, 10, 0, 0, "bend");
  const shank = frames.filter(s => s.placement === "SHANK");
  assert.equal(correctedPitch(frames, null)(shank[1]), null);
  assert.equal(correctedPitch(frames, 10)(shank[0]), null);
  assert.equal(correctedPitch(frames, -10)(shank.at(-1)!), null);
  assert.equal(correctedPitch(frames.filter(s => at(s) === 0 || at(s) >= 300), 0)(shank[1]), null);
});

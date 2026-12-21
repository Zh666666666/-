import assert from "node:assert/strict";
import { epoch, calibration } from "./synthetic-motion";
import { calculateRehabMetrics, evidencePairs } from "../src/lib/rehab-metrics";
import { baseline, modes, poseSamples, type Mode } from "./pose-samples";
import { canAnalyzeSession } from "../src/lib/ai-evidence";
import { callbackDrift } from "../src/lib/callback-drift";

function simulate(upper: number, lower: number, phase: number, noise: number, mode: Mode) {
  const samples = poseSamples(upper, lower, phase, noise, mode);
  const last = new Map<string, number>();
  for (const sample of samples) {
    last.set(sample.placement, sample.pitch!);
    sample.clinicalEligible = last.size === 2;
    sample.flexionAngle = Math.abs((last.get("THIGH") ?? 0) - (last.get("SHANK") ?? 0));
  }
  const received = mode === "jitter-loss" ? samples.filter(s => s.captureSequence! % 31 !== 0) : samples;
  const input = { samples: received, calibration: { ...calibration, baseline }, clinicalRecords: [], now: new Date(epoch + 16300) };
  const metrics = calculateRehabMetrics(input);
  const repeated = calculateRehabMetrics({ ...input, samples: [...received, ...received].reverse() });
  assert.deepEqual(repeated, metrics);
  const { dataQuality: quality, training, rom } = metrics;
  const allowed = canAnalyzeSession("COMPLETED", metrics);
  const drifted = quality.reasonCodes.includes("CALLBACK_DRIFT");
  assert.equal(drifted, mode === "time-drift" || mode === "upper-drift", [mode, upper, lower, phase, noise].join("/"));
  if (drifted) {
    assert.equal(rom.value, null);
    assert.equal(training.repetitions, null);
    assert.equal(metrics.risk.score, null);
  }
  if (drifted || quality.reasonCodes.includes("POSE_DISAGREEMENT")) {
    assert.equal(allowed, false);
    assert.deepEqual(evidencePairs(received), []);
  }
  const shifted = quality.reasonCodes.includes("RETURN_SHIFT");
  if (shifted) {
    assert.equal(allowed, false);
    assert.equal(metrics.risk.score, null);
    assert.equal(training.repetitions, null);
  }
  // Compare against the knee at actual shank capture, not callback time.
  let maxError = 0;
  if (mode === "fixed-delay" && allowed) {
    for (const s of received) {
      if (s.placement !== "SHANK" || !s.clinicalEligible) continue;
      const t = (s.captureSequence! - 1) / lower + phase / 1000;
      const truth = 95 * (1 - Math.cos(Math.PI * t / 2)) / 2;
      maxError = Math.max(maxError, Math.abs(s.flexionAngle! - truth));
    }
  }
  return { allowed, shifted, maxError, gap: quality.pairGapP95Ms ?? Infinity, reps: training.repetitions, rom: rom.value };
}

const rows = [];
for (const mode of modes) {
  for (const [upper, lower] of [[10,50], [50,10], [20,50], [50,20], [20,20]]) {
    const cases = [0, 0.5].flatMap(noise => [0, 7, 13, 29, 41].map(phase => simulate(upper, lower, phase, noise, mode)));
    rows.push({ mode, upper, lower, allowed: cases.filter(c => c.allowed).length,
      shifted: cases.filter(c => c.shifted).length,
      frameErrors: cases.filter(c => c.maxError > 3).length,
      withinTolerance: cases.filter(c => c.allowed && c.reps === 4 && Math.abs((c.rom ?? 0) - 95) <= 3).length,
      worstP95: Math.max(...cases.map(c => c.gap)) });
  }
}
console.table(rows);
for (const row of rows) {
  if (row.mode === "bend") {
    assert.equal(row.withinTolerance, 10);
    assert.ok(row.worstP95 <= (row.upper === row.lower ? 25 : 10));
  } else if (row.mode === "shared-delay" || row.mode === "jitter-loss") {
    assert.equal(row.allowed, 10);
  } else if (row.mode !== "fixed-delay") {
    assert.equal(row.allowed, 0);
    if (row.mode === "axial-slip") assert.equal(row.shifted, 10);
  }
}
const unsafe = rows.filter(r => r.mode === "fixed-delay").reduce((n, r) => n + r.allowed - r.withinTolerance, 0);
console.log("Fixed 100 ms delay: accepted outside tolerance", unsafe, "/50");
assert.equal(unsafe, 0);
console.log("Fixed delay: accepted runs with shank frame error >3 degrees", rows.reduce((n,r) => n + r.frameErrors, 0));

// Callback cadence only: sequence numbers are independent of arrival time.
function timing(seconds: number, slope: number, side: string, switchRate = false) {
  const samples = poseSamples(20, 50, 13, 0, "bend", 0, seconds);
  const seq = { THIGH: 0, SHANK: 0 };
  return samples.filter(s => {
    const t = Date.parse(s.recordedAt) - epoch;
    if (s.placement !== "THIGH" && s.placement !== "SHANK") return false;
    if (switchRate && s.placement === "SHANK" && t < 4000 && s.captureSequence! % 5 !== 1) return false;
    s.captureSequence = ++seq[s.placement];
    const drift = side === s.placement || side === "both" ? t * slope / 1000 : 0;
    const jitter = 4 * (1 + Math.sin(s.captureSequence * 17));
    s.recordedAt = new Date(epoch + t + Math.round(drift + jitter)).toISOString();
    return s.captureSequence % 31 !== 0;
  }).sort((a,b) => a.recordedAt.localeCompare(b.recordedAt));
}

for (const [seconds, slope] of [[4, 16], [8, 8], [16, 4], [32, 2]]) {
  for (const side of ["THIGH", "SHANK"]) {
    const samples = timing(seconds, slope, side);
    assert.ok(callbackDrift(samples), [seconds, slope, side].join("/"));
    assert.deepEqual(evidencePairs(samples), []);
    const metrics = calculateRehabMetrics({ samples, calibration: { ...calibration, baseline },
      clinicalRecords: [], now: new Date(epoch + seconds * 1000 + 300) });
    assert.ok(metrics.dataQuality.reasonCodes.includes("CALLBACK_DRIFT"));
    assert.equal(metrics.rom.value, null);
    assert.equal(metrics.risk.score, null);
    assert.equal(canAnalyzeSession("COMPLETED", metrics), false);
  }
  assert.equal(callbackDrift(timing(seconds, slope, "both")), false);
  assert.equal(callbackDrift(timing(seconds, 0, "SHANK", true)), false);
}
assert.equal(callbackDrift(timing(3, 20, "SHANK")), false);
assert.equal(callbackDrift(timing(24, 4, "SHANK", true)), true);
console.log("4/8/16/32 s gradual skew, sparse callbacks, shared jitter and rate changes checked");

import assert from "node:assert/strict";
import { epoch, motion, calibration } from "./synthetic-motion";
import { calculateRehabMetrics, evidencePairs } from "../src/lib/rehab-metrics";
import { measurementVersion } from "../src/lib/measurement-version";
import { canAnalyzeSession } from "../src/lib/ai-evidence";
import type { SensorSampleItem } from "../src/lib/rehab";

// Independent clocks, no network. Both sensors start at -40 degrees, away from the pitch fold.
const angleVersion = "pitch-difference-v1";
const side = { zeroGeneration: "legacy", offset: { roll: 0, pitch: -40, yaw: 0 } };
const baseline = { angleVersion, thigh: side, shank: side };
const version = measurementVersion({ angleVersion, zeroGeneration: "legacy", softwareZero: side.offset });
const templates = motion().slice(0, 2);
const modes = ["bend", "common", "yaw-drift", "axial-slip", "time-drift", "upper-drift", "jitter-loss", "shared-delay", "fixed-delay"] as const;
type Mode = typeof modes[number];

function simulate(upper: number, lower: number, phase: number, noise: number, mode: Mode) {
  const samples: SensorSampleItem[] = [];
  for (const [index, hz] of [upper, lower].entries()) {
    for (let n = 0; n <= 16 * hz; n++) {
      const t = n / hz + (index ? phase / 1000 : 0);
      const variable = (index && mode === "time-drift") || (!index && mode === "upper-drift");
      const jitter = 0.004 * (1 + Math.sin(n * 17 + index));
      const drift = variable ? t * 0.01 + (mode === "upper-drift" && noise ? jitter : 0)
        : mode === "jitter-loss" ? jitter
        : mode === "shared-delay" ? t * 0.01
        : mode === "fixed-delay" && index ? 0.1 : 0;
      const common = 25 * Math.sin(t * 4);
      const bend = mode === "common" ? 0 : 95 * (1 - Math.cos(Math.PI * t / 2)) / 2;
      const id = index + ":" + n;
      samples.push({
        ...templates[index], ...version, id, gatewaySampleId: id, captureSequence: n + 1,
        recordedAt: new Date(epoch + Math.round((t + drift) * 1000)).toISOString(),
        pitch: common + index * (bend + (mode === "axial-slip" ? t : 0)) + noise * Math.sin(n * 17 + index),
        yaw: index && mode === "yaw-drift" ? t * 2 : 0,
        gy: 100 * Math.cos(t * 4) + (index && bend ? 95 * Math.PI / 4 * Math.sin(Math.PI * t / 2) : 0),
      });
    }
  }
  samples.sort((a, b) => a.recordedAt.localeCompare(b.recordedAt));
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

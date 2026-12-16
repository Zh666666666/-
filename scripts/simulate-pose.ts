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
type Mode = "bend" | "common" | "yaw-drift" | "axial-slip" | "time-drift";

function simulate(upper: number, lower: number, phase: number, noise: number, mode: Mode) {
  const samples: SensorSampleItem[] = [];
  for (const [index, hz] of [upper, lower].entries()) {
    for (let n = 0; n <= 16 * hz; n++) {
      const t = n / hz + (index ? phase / 1000 : 0);
      const drift = index && mode === "time-drift" ? t * 0.01 : 0;
      const common = 25 * Math.sin(t * 4);
      const bend = mode === "common" ? 0 : 95 * (1 - Math.cos(Math.PI * t / 2)) / 2;
      const id = index + ":" + n;
      samples.push({
        ...templates[index], ...version, id, gatewaySampleId: id,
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
  const input = { samples, calibration: { ...calibration, baseline }, clinicalRecords: [], now: new Date(epoch + 16300) };
  const metrics = calculateRehabMetrics(input);
  const repeated = calculateRehabMetrics({ ...input, samples: [...samples, ...samples].reverse() });
  assert.deepEqual(repeated, metrics);
  const { dataQuality: quality, training, rom } = metrics;
  const allowed = canAnalyzeSession("COMPLETED", metrics);
  if (quality.reasonCodes.includes("POSE_DISAGREEMENT")) {
    assert.equal(allowed, false);
    assert.deepEqual(evidencePairs(samples), []);
  }
  const shifted = quality.reasonCodes.includes("RETURN_SHIFT");
  if (shifted) {
    assert.equal(allowed, false);
    assert.equal(metrics.risk.score, null);
    assert.equal(training.repetitions, null);
  }
  return { allowed, shifted, gap: quality.pairGapP95Ms ?? Infinity, reps: training.repetitions, rom: rom.value };
}

const rows = [];
for (const mode of ["bend", "common", "yaw-drift", "axial-slip", "time-drift"] as const) {
  for (const [upper, lower] of [[10,50], [50,10], [20,50], [50,20], [20,20]]) {
    const cases = [0, 0.5].flatMap(noise => [0, 7, 13, 29, 41].map(phase => simulate(upper, lower, phase, noise, mode)));
    rows.push({ mode, upper, lower, allowed: cases.filter(c => c.allowed).length,
      shifted: cases.filter(c => c.shifted).length,
      withinTolerance: cases.filter(c => c.allowed && c.reps === 4 && Math.abs((c.rom ?? 0) - 95) <= 3).length,
      worstP95: Math.max(...cases.map(c => c.gap)) });
  }
}
console.table(rows);
for (const row of rows) {
  if (row.mode === "bend") {
    assert.equal(row.withinTolerance, 10);
    assert.ok(row.worstP95 <= (row.upper === row.lower ? 25 : 10));
  } else if (row.mode !== "time-drift") {
    assert.equal(row.allowed, 0);
    if (row.mode === "axial-slip") assert.equal(row.shifted, 10);
  }
}
const unsafe = rows.filter(r => r.mode === "time-drift").reduce((n, r) => n + r.allowed - r.withinTolerance, 0);
console.log("Synthetic clock drift: accepted outside tolerance", unsafe, "/50");
assert.ok(unsafe <= 30, "Clock drift regression; target remains zero");

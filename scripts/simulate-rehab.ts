import { calculateRehabMetrics, sessionFlexionReview } from "../src/lib/rehab-metrics";
import type { SensorSampleItem } from "../src/lib/rehab";

// Pure, synthetic gateway-output fixtures. No transport, database or external AI.
const epoch = Date.UTC(2026, 0, 1);
const calibration = { quality: "GOOD", thighDeviceId: "sim-T", shankDeviceId: "sim-S" } as const;
function motion(hz = 20, cycles = 3, peak = 110, seed = 0) {
  const frames: SensorSampleItem[] = [];
  for (let i = 0; i <= hz * 4 * cycles; i++) {
    const phase = Math.PI * i / (2 * hz);
    for (const placement of ["THIGH", "SHANK"] as const) {
      const thigh = placement === "THIGH";
      const noise = seed ? Math.sin(i * 137 + seed * 17 + Number(thigh)) : 0;
      const angle = Math.max(0, peak * (1 - Math.cos(phase)) / 2 + noise);
      const id = "sim-" + placement + "-" + i;
      frames.push({
        id, gatewaySampleId: id, patientId: "sim", sessionId: "sim-session", placementRevision: 1,
        deviceId: thigh ? "sim-T" : "sim-S", placement, source: "HARDWARE",
        recordedAt: new Date(epoch + Math.round(i * 1000 / hz) + (thigh ? 0 : 3)).toISOString(),
        roll: 0, pitch: thigh ? 0 : angle, yaw: 0, ax: 0, ay: 0, az: 1,
        gx: 0, gy: thigh ? 0 : peak * Math.PI / 4 * Math.sin(phase), gz: 0,
        flexionAngle: angle, extensionAngle: 0, confidence: 0.95, batteryLevel: null,
        signalStrength: null, kneeAngleMode: "DUAL_SENSOR", clinicalEligible: true,
      });
    }
  }
  return frames;
}

const results: { scenario: string; pass: boolean; reps: number | null; rom: number | null; risk: string }[] = [];
function check(scenario: string, samples: SensorSampleItem[], expected: number | null, impact = false, stale = false) {
  const now = new Date(Math.max(...samples.map(s => Date.parse(s.recordedAt))) + (stale ? 40000 : 0));
  const m = calculateRehabMetrics({ samples, now, calibration, clinicalRecords: [] });
  const pass = (expected === null
    ? !m.clinicalEligible && m.risk.score === null &&
      (!["stationary", "bend-only", "starts-and-ends-at-peak", "interrupted-cycle"].includes(scenario) || m.training.repetitions === 0)
    : m.clinicalEligible && m.training.repetitions === expected && m.rom.value !== null
      && Math.abs(m.rom.value - 110) <= 3 && m.risk.level === (impact ? "HIGH" : "STABLE"))
    && !sessionFlexionReview(m)
    && m.warnings.some(w => w.code === "POSSIBLE_FALL_IMPACT") === impact;
  results.push({ scenario, pass, reps: m.training.repetitions, rom: m.rom.value, risk: m.risk.level });
}
for (const hz of [10, 20, 50]) {
  for (let seed = 0; seed < 5; seed++) check("normal-" + hz + "-" + seed, motion(hz, 3, 110, seed), 3);
}
const base = motion();
check("stationary", motion(20, 2, 0), null);
check("bend-only", motion(20, 1).slice(0, 82).map((s,i) => ({ ...s, recordedAt: new Date(epoch + Math.floor(i/2)*100 + i%2).toISOString() })), null);
check("starts-and-ends-at-peak", motion(20, 1.5).slice(80), null);
check("starts-at-peak", motion(20, 2).slice(80), 1);
const low = calculateRehabMetrics({ samples: motion(20, 3, 60), clinicalRecords: [], calibration, now: new Date(epoch + 12010) });
results.push({ scenario: "low-peak", pass: !!sessionFlexionReview(low) && low.training.repetitions === 3,
  reps: low.training.repetitions, rom: low.rom.value, risk: low.risk.level });
check("interrupted-cycle", motion(20, 1).map((s,i) => i < 82 ? s : { ...s, recordedAt: new Date(Date.parse(s.recordedAt) + 5000).toISOString() }), null);
check("one-sensor", base.filter(s => s.placement === "THIGH"), null);
check("lost-shank", base.filter((s,i) => i < 180 || s.placement === "THIGH"), null);
check("stale", base, null, false, true);
check("wrong-calibration", base.map(s => ({ ...s, deviceId: "other-" + s.placement })), null);
check("mixed-session", base.map((s,i) => i < 200 ? s : { ...s, sessionId: "other" }), null);
check("replay-reordered", [...base, ...base].reverse(), 3);
check("wrong-revision", base.map(s => s.placement === "THIGH" ? s : { ...s, placementRevision: 2 }), null);
check("same-device", base.map(s => ({ ...s, deviceId: "sim-T" })), null);
check("low-confidence", base.map(s => ({ ...s, confidence: 0.2 })), null);
check("noise-only", motion(20, 3, 0, 3), null);
check("shaking", base.map((s,i) => ({ ...s, gx: i < 30 ? 650 : 0 })), 3);
const impact = motion();
impact[10].az = 0.2;
impact[12].az = 3.5;
impact[14].gx = 620;
check("impact-sequence", impact, 3, true);
console.table(results);
const failed = results.filter(r => !r.pass);
console.log(JSON.stringify({ syntheticOnly: true, scenarios: results.length, failed: failed.map(r => r.scenario) }));
if (failed.length) process.exitCode = 1;

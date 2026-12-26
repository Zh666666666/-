import assert from "node:assert/strict";
import test from "node:test";
import { calculateLiveWindow, calculateRehabMetrics, liveSamplesPerSide } from "../src/lib/rehab-metrics";
import { sessionHistoryPoint } from "../src/lib/session-history";
import { baseline, poseSamples } from "./pose-samples";
import { calibration, epoch } from "./synthetic-motion";

// Synthetic hardware-contract fixtures only. The shank callback delay ramps
// up for eight seconds and back down, leaving no residual offset.
for (const [name, hz, driftStart, liveReady, fullReady] of [
  ["early drift outside 36 s", 20, 0, true, false],
  ["normal control", 20, null, true, true],
  ["late drift inside 36 s", 20, 48, false, false],
  ["50 Hz early drift beyond 1800 frames per side", 50, 0, true, false],
] as const) {
  test(name, () => {
    const samples = poseSamples(hz, hz, 0, 0, "bend", 0, 64);
    for (const sample of samples) {
      const t = Date.parse(sample.recordedAt) - epoch;
      sample.clinicalEligible = true;
      sample.flexionAngle = 95 * (1 - Math.cos(Math.PI * t / 2000)) / 2;
      if (sample.placement === "SHANK" && driftStart !== null) {
        const ramp = Math.max(0, 8000 - Math.abs(t - driftStart * 1000 - 8000));
        sample.recordedAt = new Date(epoch + t + Math.round(ramp / 100)).toISOString();
      }
    }
    samples.sort((a, b) => a.recordedAt.localeCompare(b.recordedAt));
    const input = { samples, calibration: { ...calibration, baseline },
      clinicalRecords: [], now: new Date(epoch + 64500) };
    // The API caps each stream before calculateLiveWindow applies its inclusive time cutoff.
    const recent = ["THIGH", "SHANK"].flatMap(side =>
      samples.filter(s => s.placement === side).slice(-liveSamplesPerSide));
    const live = calculateLiveWindow({ ...input, samples: recent }, "ACTIVE").metrics;
    const full = calculateRehabMetrics(input);
    const session = { id: samples[0].sessionId!, patientId: samples[0].patientId,
      status: "COMPLETED", source: "HARDWARE" };
    const point = sessionHistoryPoint(session, samples, full);
    const summary = (m: typeof full) => {
      const { candidateSamples, measurementStatus, reasonCodes } = m.dataQuality;
      return { candidateSamples, measurementStatus, clinicalEligible: m.clinicalEligible, reasonCodes };
    };
    console.log(JSON.stringify({ name, live: summary(live), full: summary(full), sessionHistoryPoint: !!point }));

    assert.equal(full.dataQuality.candidateSamples, 2 * (64 * hz + 1));
    assert.equal(live.dataQuality.candidateSamples, hz === 50 ? 3600 : 1442);
    if (hz === 50) {
      assert.equal(liveSamplesPerSide, 1800);
      assert.equal(calculateLiveWindow(input).metrics.dataQuality.candidateSamples, 3602);
    }
    for (const [metrics, ready] of [[live, liveReady], [full, fullReady]] as const) {
      assert.equal(metrics.clinicalEligible, ready);
      assert.equal(metrics.dataQuality.measurementStatus, ready ? "READY" : "TECHNICAL_ISSUE");
      assert.equal(metrics.dataQuality.reasonCodes.includes("CALLBACK_DRIFT"), !ready);
    }
    if (fullReady) assert.ok(point);
    else assert.equal(point, null);
  });
}

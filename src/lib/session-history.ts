import type { RehabMetrics } from "./rehab-metrics";
import type { KneeDataPoint, SensorSampleItem } from "./rehab";

// Only finalized, versioned sessions produce this projection. Legacy sessions
// already have point records and must not be counted a second time.
export function sessionHistoryPoint(
  session: { id: string; patientId: string; status: string; source: string },
  samples: SensorSampleItem[], metrics: RehabMetrics,
): KneeDataPoint | null {
  const { peakFlexion, extensionDeficit } = metrics.rom;
  const { repetitions, activeDurationSeconds } = metrics.training;
  if (session.status !== "COMPLETED" || session.source !== "HARDWARE"
    || !metrics.clinicalEligible || metrics.provenance !== "HARDWARE"
    || metrics.dataQuality.calibrationStatus !== "GOOD"
    || peakFlexion === null || extensionDeficit === null || !repetitions || activeDurationSeconds === null
    || !samples.length || samples.some(s => s.patientId !== session.patientId || s.sessionId !== session.id
      || s.angleVersion !== "pitch-difference-v1")) return null;
  return {
    id: "training:" + session.id, patientId: session.patientId, source: "HARDWARE",
    recordedAt: samples.reduce((t, s) => s.recordedAt > t ? s.recordedAt : t, ""),
    flexionAngle: peakFlexion, extensionAngle: extensionDeficit,
    activityFrequency: repetitions, activityDuration: Math.round(activeDurationSeconds / 6) / 10,
    painScore: null, batteryLevel: null, signalStrength: null,
  };
}

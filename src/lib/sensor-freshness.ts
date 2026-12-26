import type { SensorSampleItem } from "./rehab";

type Frame = Pick<SensorSampleItem, "recordedAt" | "source" | "gatewaySampleId" | "ingestIntegrity"
  | "patientId" | "deviceId" | "placement" | "sessionId" | "placementRevision" | "receivedAt">;
type Reading = Frame | null | undefined;

export const LIVE_WINDOW_MS = 2000;
export const REFRESH_MS = 180;

export function endToEndLatency(sample: Reading, now: number) {
  if (!sample) return null;
  const age = now - Date.parse(sample.recordedAt);
  return Number.isFinite(age) && age >= 0 ? age : null;
}

export function isTrustedRealtimeSample(sample: Reading, now: number) {
  const age = endToEndLatency(sample, now);
  const transit = sample?.receivedAt ? Date.parse(sample.receivedAt) - Date.parse(sample.recordedAt) : null;
  return Boolean(sample?.source === "HARDWARE" && sample.gatewaySampleId && sample.ingestIntegrity === "MATCHED"
    && age !== null && age <= LIVE_WINDOW_MS && (transit === null || (transit >= 0 && transit <= LIVE_WINDOW_MS)));
}

export function isLivePair(thigh: Reading, shank: Reading, now: number) {
  return Boolean(thigh && shank && thigh.placement === "THIGH" && shank.placement === "SHANK"
    && thigh.patientId === shank.patientId && thigh.sessionId && thigh.sessionId === shank.sessionId
    && thigh.placementRevision === shank.placementRevision
    && thigh.deviceId && shank.deviceId && thigh.deviceId !== shank.deviceId
    && isTrustedRealtimeSample(thigh, now) && isTrustedRealtimeSample(shank, now)
    && Math.abs(Date.parse(thigh.recordedAt) - Date.parse(shank.recordedAt)) <= 200);
}

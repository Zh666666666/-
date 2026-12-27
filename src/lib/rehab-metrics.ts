import { calculateMovementQuality, type MovementQuality } from "./movement-quality";
import { hasAttitudeIntegrityFailure, imuDiagnostics, isCorruptSixAxisFrame } from "./imu-health";
import { measurementIssue } from "./measurement-version";
import { poseIssue, verifyGravityTilt } from "./pose-consistency";
import { callbackDrift } from "./callback-drift";
import type { KneeDataPoint, SensorImpactFrame, SensorSampleItem } from "@/lib/rehab";

export type MetricRiskLevel = "INSUFFICIENT_DATA" | "STABLE" | "WATCH" | "HIGH";
export type MetricWarningSeverity = "INFO" | "WATCH" | "HIGH";
export type MeasurementStatus = "READY" | "COLLECTING" | "SETUP_REQUIRED" | "TECHNICAL_ISSUE";

export type RehabMetricWarning = {
  code: "DATA_STALE" | "ROM_REGRESSION" | "PAIN_HIGH" | "POSSIBLE_FALL_IMPACT" | "SENSOR_DETACHED" | "SIX_AXIS_DEGRADED" | "ZERO_OFFSET_SUSPECT";
  severity: MetricWarningSeverity;
  title: string;
  evidence: string;
  action: string;
  requiresHumanConfirmation: boolean;
};

export type RehabMetrics = {
  movementQuality?: MovementQuality | null;
  generatedAt: string;
  clinicalEligible: boolean;
  provenance: "HARDWARE" | "DEMO" | "MIXED" | "UNKNOWN";
  dataQuality: {
    score: number;
    label: "INSUFFICIENT" | "FAIR" | "GOOD";
    eligibleSamples: number;
    candidateSamples: number;
    meanConfidence: number | null;
    freshnessSeconds: number | null;
    synchronizedPairs: number;
    pairGapP95Ms: number | null;
    observationSeconds: number;
    samplingRegularityPercent: number;
    motionPlausibilityPercent: number;
    calibrationStatus: "GOOD" | "MISSING" | "MISMATCHED" | "NOT_GOOD";
    measurementStatus: MeasurementStatus;
    reasonCodes: string[];
    formula: string;
  };
  rom: {
    value: number | null;
    minimumFlexion: number | null;
    peakFlexion: number | null;
    extensionDeficit: number | null;
    targetFlexion: number;
    targetCompletionPercent: number | null;
    formula: string;
  };
  training: {
    repetitions: number | null;
    activeDurationSeconds: number | null;
    cadencePerMinute: number | null;
    formula: string;
  };
  trend: {
    recentFlexion: number | null;
    previousFlexion: number | null;
    changeDegrees: number | null;
    formula: string;
  };
  risk: {
    score: number | null;
    level: MetricRiskLevel;
    factors: Array<{ name: string; points: number; evidence: string }>;
    formula: string;
  };
  warnings: RehabMetricWarning[];
  safetyBoundary: string[];
};

type MetricInput = {
  patientId?: string;
  samples: SensorSampleItem[];
  clinicalRecords: KneeDataPoint[];
  targetFlexion?: number | null;
  calibration?: {
    baseline?: unknown;
    quality: "PENDING" | "GOOD" | "FAIR" | "POOR";
    thighDeviceId: string | null;
    shankDeviceId: string | null;
  } | null;
  now?: Date;
};

type SynchronizedPair = {
  at: number;
  gapMs: number;
  flexionAngle: number;
  confidence: number;
  thighDeviceId: string | null;
  shankDeviceId: string | null;
  representative: SensorSampleItem;
  thigh: SensorSampleItem;
  shank: SensorSampleItem;
};

const round = (value: number, digits = 1) => {
  const scale = 10 ** digits;
  return Math.round(value * scale) / scale;
};

const clamp = (value: number, minimum: number, maximum: number) => (
  Math.min(maximum, Math.max(minimum, value))
);

function quantile(values: number[], fraction: number) {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const position = (sorted.length - 1) * fraction;
  const lower = Math.floor(position);
  const upper = Math.ceil(position);
  if (lower === upper) return sorted[lower];
  return sorted[lower] + (sorted[upper] - sorted[lower]) * (position - lower);
}

function mean(values: number[]) {
  return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null;
}

function vectorMagnitude(x: number | null, y: number | null, z: number | null) {
  if (typeof x !== "number" || typeof y !== "number" || typeof z !== "number") return null;
  return Math.sqrt(x ** 2 + y ** 2 + z ** 2);
}

export function sessionFlexionReview(metrics: RehabMetrics) {
  const peak = metrics.rom.peakFlexion;
  const threshold = Math.min(78, metrics.rom.targetFlexion);
  if (!metrics.clinicalEligible || metrics.dataQuality.calibrationStatus !== "GOOD"
    || peak === null || peak >= threshold || !metrics.training.repetitions) return null;
  return {
    type: "ROM_LOW" as const, severity: "MEDIUM" as const,
    title: "本次训练的弯曲幅度需复核",
    message: `本次完整训练的屈曲角 P95 为 ${peak}°，低于系统复核线 ${threshold}°。请核对佩戴和训练情况。`,
    metric: "sessionPeakFlexion", value: peak, threshold,
  };
}

function movingMedian(values: number[]) {
  return values.map((_, index) => {
    const window = values.slice(Math.max(0, index - 1), Math.min(values.length, index + 2));
    return quantile(window, 0.5) ?? values[index];
  });
}

// Low-level pairing only. Input must be ordered and deduplicated; not a quality gate.
export function buildSynchronizedPairs(samples: SensorSampleItem[]) {
  const eligible = samples.filter((sample) => (
    sample.source === "HARDWARE"
    && sample.clinicalEligible
    && sample.kneeAngleMode === "DUAL_SENSOR"
    && typeof sample.flexionAngle === "number"
    && typeof sample.confidence === "number"
    && sample.confidence >= 0.7
    && Number.isFinite(new Date(sample.recordedAt).getTime())
  ));
  return matchSensorFrames(eligible).map(({ thigh, shank, thighAt, shankAt, bestGap }) => {
    // The gateway recomputes on each arrival. The earlier estimate can still use the previous peer frame.
    const representative = shankAt >= thighAt ? shank : thigh;
    return {
      at: Math.max(thighAt, shankAt),
      gapMs: bestGap,
      flexionAngle: representative.flexionAngle as number,
      confidence: Math.min(thigh.confidence as number, shank.confidence as number),
      thighDeviceId: thigh.deviceId,
      shankDeviceId: shank.deviceId,
      representative,
      thigh,
      shank,
    };
  });
}

type TimedFrame = Pick<SensorSampleItem, "placement" | "recordedAt" | "deviceId">
  & Partial<Pick<SensorSampleItem, "sessionId" | "patientId" | "placementRevision">>;

export function matchSensorFrames<T extends TimedFrame>(eligible: readonly T[]) {
  const thighs = eligible.filter((sample) => sample.placement === "THIGH");
  const shanks = eligible.filter((sample) => sample.placement === "SHANK");
  const matches: { thigh: T; shank: T; thighAt: number; shankAt: number; bestGap: number }[] = [];
  let i = 0, j = 0;
  // Mutual nearest neighbours, ordered and one-to-one. A faster stream must
  // not reserve the next slow sample while a closer reading is still ahead.
  while (i < thighs.length && j < shanks.length) {
    const thigh = thighs[i], shank = shanks[j];
    const thighAt = Date.parse(thigh.recordedAt);
    const shankAt = Date.parse(shank.recordedAt);
    const bestGap = Math.abs(thighAt - shankAt);
    if (thighAt < shankAt && i + 1 < thighs.length
      && Math.abs(Date.parse(thighs[i + 1].recordedAt) - shankAt) < bestGap) {
      i++;
      continue;
    }
    if (shankAt < thighAt && j + 1 < shanks.length
      && Math.abs(Date.parse(shanks[j + 1].recordedAt) - thighAt) < bestGap) {
      j++;
      continue;
    }
    if (bestGap > 200 || !thigh.deviceId || !shank.deviceId || thigh.deviceId === shank.deviceId
      || thigh.patientId !== shank.patientId || thigh.sessionId !== shank.sessionId
      || thigh.placementRevision !== shank.placementRevision) {
      if (thighAt <= shankAt) i++;
      else j++;
      continue;
    }
    i++;
    j++;
    matches.push({ thigh, shank, thighAt, shankAt, bestGap });
  }
  return matches;
}

function samplingRegularity(pairs: SynchronizedPair[]) {
  if (pairs.length < 2) return 0;
  const gaps = pairs.slice(1).map((pair, index) => pair.at - pairs[index].at).filter((gap) => gap > 0);
  if (!gaps.length) return 0;
  const medianGap = quantile(gaps, 0.5) ?? 0;
  const maximumRegularGap = Math.max(1_000, medianGap * 3);
  return gaps.filter((gap) => gap <= maximumRegularGap && gap <= 2_000).length / gaps.length;
}

function motionPlausibility(pairs: SynchronizedPair[]) {
  if (pairs.length < 2) return 0;
  let checked = 0;
  let plausible = 0;
  for (let index = 1; index < pairs.length; index += 1) {
    const deltaSeconds = (pairs[index].at - pairs[index - 1].at) / 1_000;
    if (deltaSeconds <= 0 || deltaSeconds > 2) continue;
    checked += 1;
    const angularRate = Math.abs(pairs[index].flexionAngle - pairs[index - 1].flexionAngle) / deltaSeconds;
    if (angularRate <= 300) plausible += 1;
  }
  return checked ? plausible / checked : 0;
}

function resolveCalibrationStatus(
  calibration: MetricInput["calibration"],
  pairs: SynchronizedPair[],
): RehabMetrics["dataQuality"]["calibrationStatus"] {
  if (!calibration) return "MISSING";
  if (calibration.quality !== "GOOD") return "NOT_GOOD";
  if (!calibration.thighDeviceId || !calibration.shankDeviceId) return "MISMATCHED";
  const thighIds = new Set(pairs.map((pair) => pair.thighDeviceId).filter(Boolean));
  const shankIds = new Set(pairs.map((pair) => pair.shankDeviceId).filter(Boolean));
  if (thighIds.size !== 1 || shankIds.size !== 1 || !thighIds.has(calibration.thighDeviceId) || !shankIds.has(calibration.shankDeviceId)) return "MISMATCHED";
  return "GOOD";
}

function countRepetitions(angles: number[]) {
  const returns: number[] = [];
  if (angles.length < 5) return { repetitions: 0, returns };
  const smoothed = movingMedian(angles);
  const low = quantile(smoothed, 0.1) ?? 0;
  const high = quantile(smoothed, 0.9) ?? low;
  const amplitude = high - low;
  if (amplitude < 15) return { repetitions: 0, returns };

  const peakThreshold = low + Math.max(15, amplitude * 0.6);
  const returnThreshold = low + Math.max(8, amplitude * 0.3);
  let phase: "start" | "bend" | "return" = "start";
  let repetitions = 0;
  let valley = Infinity;

  for (const angle of smoothed) {
    if (phase === "start" && angle <= returnThreshold) phase = "bend";
    else if (phase === "bend" && angle >= peakThreshold) {
      // Only compare troughs bracketed by peaks, never a partial start or a final hold.
      if (repetitions) returns.push(valley);
      phase = "return";
    } else if (phase === "bend") valley = Math.min(valley, angle);
    else if (phase === "return" && angle <= returnThreshold) {
      repetitions += 1;
      valley = angle;
      phase = "bend";
    }
  }

  return { repetitions, returns };
}

function changingReturns(returns: number[]) {
  return returns.some((value, i) => {
    if (i < 2) return false;
    const first = returns[i - 2], middle = returns[i - 1];
    return Math.abs(value - first) > 6 && (middle - first) * (value - middle) > 0;
  });
}

function calculateActiveDuration(segment: SynchronizedPair[]) {
  if (segment.length < 2) return 0;
  // Whole-leg rotation can have high gyro readings with no change in knee angle.
  const raw = segment.map(pair => pair.flexionAngle);
  const angles = movingMedian(raw);
  // A three-point median flattens genuine turnarounds on sparse streams.
  // Restore a peak/valley only when both flanks continue over two intervals.
  for (let i = 2; i + 2 < raw.length; i++) {
    const before = raw[i] - raw[i - 1];
    const after = raw[i + 1] - raw[i];
    if (before * after < 0 && before * (raw[i - 1] - raw[i - 2]) > 0
      && after * (raw[i + 2] - raw[i + 1]) > 0) angles[i] = raw[i];
  }
  let activeMs = 0;
  let start = 0;
  for (let end = 1; end < segment.length; end++) {
    const ms = segment[end].at - segment[start].at;
    if (ms < 100) continue;
    const speed = Math.abs(angles[end] - angles[start]) * 1000 / ms;
    if (ms <= 2000 && speed >= 10 && speed <= 300) activeMs += ms;
    start = end;
  }

  return activeMs / 1000;
}

export function detectPossibleFallImpact(samples: readonly SensorImpactFrame[], checkCoupling: boolean) {
  const hardware = samples
    .filter((sample) => sample.source === "HARDWARE" && sample.deviceId && sample.sessionId)
    .map((sample) => ({
      corrupt: isCorruptSixAxisFrame(sample),
      session: JSON.stringify([sample.patientId, sample.sessionId, sample.placementRevision]),
      deviceId: sample.deviceId,
      stream: JSON.stringify([sample.patientId, sample.sessionId, sample.deviceId, sample.placement, sample.placementRevision]),
      at: new Date(sample.recordedAt).getTime(),
      placement: sample.placement,
      acceleration: vectorMagnitude(sample.ax, sample.ay, sample.az),
      angularVelocity: vectorMagnitude(sample.gx, sample.gy, sample.gz),
    }))
    .filter((sample) => Number.isFinite(sample.at) && (sample.corrupt || (sample.acceleration !== null && sample.angularVelocity !== null)))
    .sort((a, b) => a.at - b.at);

  const detached = new Set<string>();
  const events = [];
  for (let start = 0; start < hardware.length; start += 1) {
    const origin = hardware[start];
    if (origin.corrupt || detached.has(origin.stream)) continue;
    if (origin.acceleration! >= 0.8) continue;
    const window: typeof hardware = [];
    for (let i = start; i < hardware.length && hardware[i].at - hardware[start].at <= 1200; i++) {
      if (hardware[i].stream !== origin.stream) continue;
      if (hardware[i].corrupt) break;
      window.push(hardware[i]);
    }
    if (window.length < 3 && !checkCoupling) continue;
    const impactIndex = window.findIndex((sample) => (
      sample.at > origin.at && (sample.acceleration as number) >= 3
    ));
    if (impactIndex < 0) continue;
    const rotationIndex = window.findIndex((sample, index) => (
      (index === impactIndex || sample.at > window[impactIndex].at) && (sample.angularVelocity as number) >= 500
    ));
    if (rotationIndex < 0) continue;

    const at = window[impactIndex].at;
    const opposite = origin.placement === "THIGH" ? "SHANK" : origin.placement === "SHANK" ? "THIGH" : null;
    let slip = false;
    if (checkCoupling && opposite) {
      let first = start;
      while (first > 0 && hardware[first - 1].at >= at - 600) first--;
      const peers: typeof hardware = [];
      for (let i = first; i < hardware.length && hardware[i].at <= at + 600; i++) {
        const peer = hardware[i];
        if (peer.at >= at - 600 && !peer.corrupt && peer.session === origin.session
          && peer.placement === opposite && peer.deviceId !== origin.deviceId) peers.push(peer);
      }
      slip = peers.length >= 3 && peers.every(p => p.deviceId === peers[0].deviceId
        && p.acceleration! >= .7 && p.acceleration! <= 1.4 && p.angularVelocity! < 80);
    }
    if (slip) detached.add(origin.stream);
    else if (window.length < 3) continue;
    events.push({
      at, slip, placement: origin.placement,
      minimumAcceleration: origin.acceleration!,
      peakAcceleration: Math.max(
        ...window.slice(impactIndex, rotationIndex + 1).map((sample) => sample.acceleration as number),
      ),
      peakAngularVelocity: Math.max(
        ...window.slice(impactIndex, rotationIndex + 1).map((sample) => sample.angularVelocity as number),
      ),
    });
  }
  return events.sort((a, b) => a.at - b.at);
}

function resolveProvenance(samples: SensorSampleItem[]): RehabMetrics["provenance"] {
  const sources = new Set(samples.map((sample) => sample.source));
  if (sources.size === 0) return "UNKNOWN";
  if (sources.size > 1) return "MIXED";
  return sources.has("HARDWARE") ? "HARDWARE" : sources.has("DEMO") ? "DEMO" : "MIXED";
}

function orderedSamples(samples: SensorSampleItem[]) {
  const seen = new Set<string>();
  return samples.filter(s => {
    const key = s.gatewaySampleId || s.id;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  }).sort((a, b) => Date.parse(a.recordedAt) - Date.parse(b.recordedAt));
}

// Keep the risk scan on the original timeline. Only the attached segment can provide angles.
function assessmentWindow(ordered: SensorSampleItem[], riskSamples = ordered) {
  // Legacy streams retain the original high-priority impact review.
  const v2 = ordered.length > 0 && ordered.every(s => s.angleVersion === "gravity-tilt-v2");
  const impacts = detectPossibleFallImpact(riskSamples, v2);
  const slip = impacts.find(e => e.slip);
  const segment = slip ? ordered.filter(s => Date.parse(s.recordedAt) <= slip.at - 300) : ordered;
  const findings = imuDiagnostics(segment);
  const corrupt = v2 ? segment.filter(isCorruptSixAxisFrame) : [];
  const withinLimit = (["THIGH", "SHANK"] as const).every(side =>
    corrupt.filter(s => s.placement === side).length * 4 <= segment.filter(s => s.placement === side).length);
  const degraded = corrupt.length > 0 && withinLimit && !hasAttitudeIntegrityFailure(findings);
  const issues: string[] = degraded ? [] : findings.map(f => f.code);
  if (!withinLimit) issues.push("SIX_AXIS_CORRUPTION_LIMIT");
  const clean = degraded ? segment.filter(s => !isCorruptSixAxisFrame(s)) : segment;
  return { slip, segment, clean, issues, degraded, corrupt, possibleFall: impacts.find(e => !e.slip) };
}

function verifiedPairs(samples: SensorSampleItem[]) {
  const pairs = buildSynchronizedPairs(samples);
  if (pairs[0]?.thigh.angleVersion !== "gravity-tilt-v2") return { pairs, problem: poseIssue(pairs) };
  const result = verifyGravityTilt(pairs);
  if (!Array.isArray(result)) return { pairs, problem: result };
  for (const [i, pair] of pairs.entries()) pair.flexionAngle = result[i];
  return { pairs, problem: null };
}

export function evidencePairs(samples: SensorSampleItem[]) {
  if (measurementIssue(samples)) return [];
  const ordered = orderedSamples(samples);
  const { clean, issues } = assessmentWindow(ordered);
  if (issues.length || callbackDrift(clean)) return [];
  const { pairs, problem } = verifiedPairs(clean);
  if (problem) return [];
  const count = Math.min(40, pairs.length);
  return Array.from({ length: count }, (_, i) => {
    const index = count === 1 ? 0 : Math.round(i * (pairs.length - 1) / (count - 1));
    return [pairs[index].thigh, pairs[index].shank];
  }).flat();
}

// Keep the longest (32 s) drift window plus a margin at 50 Hz. The response
// still contains only the requested preview frames, not this analysis buffer.
export const liveSamplesPerSide = 1800;

export function calculateLiveWindow(input: MetricInput, status?: string) {
  const newest = input.samples.reduce((t, s) => Math.max(t, Date.parse(s.recordedAt)), 0);
  const samples = input.samples.filter(s => !(Date.parse(s.recordedAt) < newest - 36_000));
  const { metrics, synchronizedPairs } = evaluate({ ...input, samples });
  const clinicalRecords: { recordedAt: string; flexionAngle: number; source: "HARDWARE" }[] = [];
  if (status !== "ABORTED" && metrics.clinicalEligible && metrics.dataQuality.calibrationStatus === "GOOD") {
    // Use complete clock-aligned bins, so polling does not move the boundaries.
    const start = synchronizedPairs[0].at;
    const end = synchronizedPairs.at(-1)!.at;
    for (let t = Math.ceil(start / 10000) * 10000; t + 10000 <= end; t += 10000) {
      const bin = synchronizedPairs.filter(p => p.at >= t && p.at < t + 10000);
      if (!bin.length || bin[0].at - t > 250 || t + 10000 - bin.at(-1)!.at > 250
        || bin.some((p,i) => i > 0 && p.at - bin[i-1].at > 250)) continue;
      const peak = quantile(bin.map(p => p.flexionAngle), 0.95);
      if (peak !== null) clinicalRecords.push({
        recordedAt: new Date(t + 10000).toISOString(), flexionAngle: round(peak), source: "HARDWARE",
      });
    }
  }
  return { metrics, clinicalRecords };
}

export function calculateRehabMetrics(input: MetricInput): RehabMetrics {
  return evaluate(input).metrics;
}

function evaluate({
  patientId,
  samples,
  clinicalRecords,
  targetFlexion = 110,
  calibration = null,
  now = new Date(),
}: MetricInput) {
  const target = clamp(targetFlexion ?? 110, 60, 150);
  const owners = new Set(samples.map(s => s.patientId));
  const owner = patientId ?? (owners.size === 1 ? samples[0].patientId : null);
  const ordered = orderedSamples(samples);
  const riskSamples = ordered.filter(s => s.patientId === owner && Date.parse(s.recordedAt) <= now.getTime());
  const { slip, possibleFall, segment: attached, clean, issues: imuIssues, degraded, corrupt } =
    assessmentWindow(ordered, riskSamples);
  const candidateAngles = attached.filter((sample) => typeof sample.flexionAngle === "number");
  const issue = measurementIssue(samples, calibration ? calibration.baseline ?? null : undefined);
  const { pairs: synchronizedPairs, problem: poseProblem } = verifiedPairs(issue ? [] : clean);
  const drifting = !issue && callbackDrift(attached);
  const confidences = synchronizedPairs.map((pair) => pair.confidence);
  const latestTimestamp = ordered.at(-1)?.recordedAt;
  const freshnessSeconds = latestTimestamp
    ? Math.max(0, (now.getTime() - new Date(latestTimestamp).getTime()) / 1000)
    : null;
  const meanConfidence = mean(confidences);
  const eligibleRatio = candidateAngles.length ? (synchronizedPairs.length * 2) / candidateAngles.length : 0;
  const freshnessFactor = freshnessSeconds === null ? 0 : clamp(1 - freshnessSeconds / 30, 0, 1);
  const observationSeconds = synchronizedPairs.length >= 2
    ? (synchronizedPairs.at(-1)!.at - synchronizedPairs[0].at) / 1_000
    : 0;
  const regularity = samplingRegularity(synchronizedPairs);
  const plausibility = motionPlausibility(synchronizedPairs);
  const pairGapP95Ms = quantile(synchronizedPairs.map((pair) => pair.gapMs), 0.95);
  const calibrationStatus = resolveCalibrationStatus(calibration, synchronizedPairs);
  let repetitionsBeforeGate = 0;
  let returnShift = false;
  let activeSeconds = 0;
  const breaks = new Set<number>();
  let segment: SynchronizedPair[] = [];
  // Return drift needs consecutive observed troughs, even if a short dropout
  // still leaves enough evidence to count a full bend and return.
  let contiguousStart = 0;
  function checkReturns() {
    if (!segment[0]?.thigh.angleVersion) return;
    const angles = segment.slice(contiguousStart).map(p => p.flexionAngle);
    if (changingReturns(countRepetitions(angles).returns)) returnShift = true;
    contiguousStart = segment.length;
  }
  function finishSegment() {
    const cycle = countRepetitions(segment.map(pair => pair.flexionAngle));
    repetitionsBeforeGate += cycle.repetitions;
    if (contiguousStart) checkReturns();
    else if (segment[0]?.thigh.angleVersion && changingReturns(cycle.returns)) returnShift = true;
    contiguousStart = 0;
    activeSeconds += calculateActiveDuration(segment);
    segment = [];
  }
  let badIndex = 0;
  for (const [i, pair] of synchronizedPairs.entries()) {
    const prev = synchronizedPairs[i - 1];
    // Allow up to two 250 ms intervals only across a documented v2 dropout.
    while (prev && badIndex < corrupt.length && Date.parse(corrupt[badIndex].recordedAt) <= prev.at) badIndex++;
    const dropout = degraded && badIndex < corrupt.length && Date.parse(corrupt[badIndex].recordedAt) < pair.at;
    if (prev && dropout && pair.at - prev.at > 250) checkReturns();
    const maxGap = !pair.thigh.angleVersion ? 2000 : dropout ? 500 : 250;
    if (prev && (pair.at - prev.at > maxGap || pair.thighDeviceId !== prev.thighDeviceId
      || pair.shankDeviceId !== prev.shankDeviceId || pair.representative.patientId !== prev.representative.patientId
      || pair.representative.sessionId !== prev.representative.sessionId
      || pair.representative.placementRevision !== prev.representative.placementRevision)) {
      breaks.add(i);
      finishSegment();
    }
    segment.push(pair);
  }
  finishSegment();
  const reasonCodes: string[] = [...new Set(imuIssues)];
  if (issue) reasonCodes.push(issue);
  if (poseProblem) reasonCodes.push(poseProblem);
  if (drifting) reasonCodes.push("CALLBACK_DRIFT");
  if (returnShift) reasonCodes.push("RETURN_SHIFT");
  if (!calibration && synchronizedPairs[0]?.thigh.angleVersion) reasonCodes.push("CALIBRATION_MISSING");
  if (patientId && samples.some(s => s.patientId !== patientId)) reasonCodes.push("PATIENT_MISMATCH");
  if (ordered.some(s => !(Date.parse(s.recordedAt) <= now.getTime()))) reasonCodes.push("INVALID_CAPTURE_TIME");
  if (new Set(ordered.map(s => JSON.stringify([s.patientId, s.sessionId, s.placementRevision]))).size > 1) reasonCodes.push("MIXED_SESSION");
  if (calibration && calibrationStatus !== "GOOD") reasonCodes.push("CALIBRATION_" + calibrationStatus);
  if (freshnessSeconds !== null && freshnessSeconds > 30) reasonCodes.push("DATA_STALE");
  const lastPair = synchronizedPairs.at(-1);
  if (lastPair && attached.length && Date.parse(attached.at(-1)!.recordedAt) - lastPair.at > 2000) reasonCodes.push("PAIR_STREAM_LOST");
  if (resolveProvenance(ordered) !== "HARDWARE") reasonCodes.push("NOT_HARDWARE");
  if (synchronizedPairs.length < 6) reasonCodes.push("TOO_FEW_SYNCHRONIZED_PAIRS");
  if (observationSeconds < 3) reasonCodes.push("OBSERVATION_TOO_SHORT");
  if (pairGapP95Ms === null || pairGapP95Ms > 200) reasonCodes.push("PAIR_SYNC_FAILED");
  if (regularity < 0.7) reasonCodes.push("IRREGULAR_SAMPLING");
  if (plausibility < 0.8) reasonCodes.push("IMPLAUSIBLE_MOTION");
  if (repetitionsBeforeGate < 1) reasonCodes.push("NO_COMPLETE_MOVEMENT_CYCLE");
  const qualityScore = Math.round(
    (meanConfidence ?? 0) * 25
    + clamp(eligibleRatio, 0, 1) * 20
    + freshnessFactor * 15
    + clamp(synchronizedPairs.length / 20, 0, 1) * 10
    + clamp(observationSeconds / 8, 0, 1) * 10
    + regularity * 10
    + plausibility * 10,
  );
  if (qualityScore < 70) reasonCodes.push("QUALITY_SCORE_LOW");
  const clinicalEligible = reasonCodes.length === 0;
  const measurementStatus: MeasurementStatus = clinicalEligible
    ? "READY"
    : imuIssues.length || drifting ? "TECHNICAL_ISSUE"
    : issue || poseProblem || returnShift || reasonCodes.includes("CALIBRATION_MISSING") ? "SETUP_REQUIRED"
    : synchronizedPairs.length < 6 || observationSeconds < 3 || repetitionsBeforeGate < 1
        ? "COLLECTING"
        : "TECHNICAL_ISSUE";
  const angles = synchronizedPairs.map((pair) => pair.flexionAngle);
  const hasObservableMeasurement = !imuIssues.length && !drifting && !poseProblem && !returnShift && synchronizedPairs.length >= 2 && observationSeconds >= 1;
  const minimumFlexion = hasObservableMeasurement ? quantile(angles, 0.05) : null;
  const peakFlexion = hasObservableMeasurement ? quantile(angles, 0.95) : null;
  const rom = minimumFlexion !== null && peakFlexion !== null ? Math.max(0, peakFlexion - minimumFlexion) : null;
  const activeDurationSeconds = hasObservableMeasurement ? activeSeconds : null;
  const repetitions = hasObservableMeasurement ? repetitionsBeforeGate : null;
  const cadence = repetitions !== null && activeDurationSeconds !== null && activeDurationSeconds >= 10
    ? repetitions / (activeDurationSeconds / 60)
    : null;

  // Historical hardware points are instantaneous poses, not comparable session peaks.
  const orderedRecords = clinicalRecords.filter(record => record.source === "MANUAL"
    && record.patientId === owner && Date.parse(record.recordedAt) <= now.getTime())
    .sort((a, b) => new Date(a.recordedAt).getTime() - new Date(b.recordedAt).getTime())
    .slice(-6);
  const recordSpanMs = orderedRecords.length >= 2
    ? new Date(orderedRecords.at(-1)!.recordedAt).getTime() - new Date(orderedRecords[0].recordedAt).getTime()
    : 0;
  const recordAngles = orderedRecords.map((record) => record.flexionAngle);
  const recentFlexion = mean(recordAngles.slice(-3));
  const previousFlexion = recordAngles.length >= 6 && recordSpanMs >= 12 * 60 * 60 * 1_000
    ? mean(recordAngles.slice(-6, -3))
    : null;
  const trendChange = recentFlexion !== null && previousFlexion !== null ? recentFlexion - previousFlexion : null;
  const latestPain = orderedRecords.at(-1)?.painScore ?? null;

  const movementQuality = rom === null ? null : calculateMovementQuality(synchronizedPairs, rom, breaks);
  const warnings: RehabMetricWarning[] = [];
  if (movementQuality?.zeroOffsetSuspect) warnings.push({
    code: "ZERO_OFFSET_SUSPECT", severity: "WATCH", title: "归零起点可能偏离完全伸直位",
    evidence: `本次实测全行程达 ${movementQuality.signedRomDeg}°，起点偏差可能让读数偏小，不能据此判断关节僵硬。`,
    action: "请在舒适范围内将双腿完全伸直，静止 2 秒后重新归零复核，切勿强压。", requiresHumanConfirmation: true,
  });
  if (freshnessSeconds !== null && freshnessSeconds > 30) {
    warnings.push({
      code: "DATA_STALE",
      severity: "WATCH",
      title: "传感器数据已中断",
      evidence: `最近样本距今 ${Math.round(freshnessSeconds)} 秒，超过 30 秒运行阈值。`,
      action: "检查手机蓝牙、网关采集状态、网络和离线队列。",
      requiresHumanConfirmation: false,
    });
  }
  if (trendChange !== null && trendChange <= -10) {
    warnings.push({
      code: "ROM_REGRESSION",
      severity: trendChange <= -15 ? "HIGH" : "WATCH",
      title: "屈曲趋势出现回退",
      evidence: `最近 3 个临床点均值较此前 3 个下降 ${Math.abs(round(trendChange))}°。`,
      action: "护士复核疼痛、肿胀、测量姿势和传感器校准，不以单次结果调整处方。",
      requiresHumanConfirmation: true,
    });
  }
  if (latestPain !== null && latestPain >= 7) {
    warnings.push({
      code: "PAIN_HIGH",
      severity: "HIGH",
      title: "患者报告疼痛较高",
      evidence: `最近一次疼痛评分为 ${latestPain}/10。`,
      action: "暂停自行加量并联系护士或医生评估；若伴胸痛、呼吸困难等急症表现应立即急救。",
      requiresHumanConfirmation: true,
    });
  }
  if (slip) warnings.push({
    code: "SENSOR_DETACHED", severity: "WATCH", title: "疑似传感器滑落",
    evidence: `${slip.placement === "THIGH" ? "大腿" : "小腿"}传感器受到冲击，另一侧平稳。已剔除冲击前 300 毫秒起的尾段。`,
    action: "确认人员安全，检查固定带并重新归零。", requiresHumanConfirmation: true,
  });
  if (degraded) warnings.push({
    code: "SIX_AXIS_DEGRADED", severity: "INFO", title: "六轴信号部分受损",
    evidence: `评估段共 ${attached.length} 帧，已过滤 ${corrupt.length} 帧异常六轴数据。`,
    action: "检查传感器连接和供电。", requiresHumanConfirmation: false,
  });
  if (possibleFall) {
    warnings.push({
      code: "POSSIBLE_FALL_IMPACT",
      severity: "HIGH",
      title: "检测到一次较强晃动",
      evidence: `${possibleFall.placement === "THIGH" ? "大腿" : possibleFall.placement === "SHANK" ? "小腿" : "同一"}设备在 1.2 秒内出现低加速度 ${round(possibleFall.minimumAcceleration, 2)}g、冲击 ${round(possibleFall.peakAcceleration, 2)}g、峰值角速度 ${round(possibleFall.peakAngularVelocity, 0)}°/s。`,
      action: "请先确认家人是否安全、有无疼痛或跌倒；这只是实验性冲击筛查，不能判断是否真的跌倒。",
      requiresHumanConfirmation: true,
    });
  }

  const factors: RehabMetrics["risk"]["factors"] = [];
  if (clinicalEligible && peakFlexion !== null && minimumFlexion !== null) {
    const targetGap = Math.max(0, target - peakFlexion);
    const points = round(clamp(targetGap / 30, 0, 1) * 30, 0);
    if (points > 0) factors.push({ name: "目标屈曲差距", points, evidence: `P95 ${round(peakFlexion)}°，个体目标 ${target}°` });

    const extensionDeficit = Math.max(0, minimumFlexion);
    const extensionPoints = round(clamp(extensionDeficit / 15, 0, 1) * 15, 0);
    if (extensionPoints > 0) factors.push({ name: "伸直缺失", points: extensionPoints, evidence: `P05 ${round(minimumFlexion)}°` });
  }
  if (trendChange !== null && trendChange < 0) {
    const points = round(clamp(Math.abs(trendChange) / 15, 0, 1) * 20, 0);
    if (points > 0) factors.push({ name: "近期趋势回退", points, evidence: `${round(trendChange)}°` });
  }
  if (latestPain !== null && latestPain > 3) {
    const points = round(clamp((latestPain - 3) / 7, 0, 1) * 20, 0);
    if (points > 0) factors.push({ name: "疼痛负担", points, evidence: `${latestPain}/10` });
  }
  if (activeDurationSeconds !== null && activeDurationSeconds >= 60 && (repetitions ?? 0) < 3) {
    factors.push({ name: "有效重复不足", points: 15, evidence: `${repetitions ?? 0} 次 / ${round(activeDurationSeconds, 0)} 秒活动` });
  }

  const possibleFallWarning = warnings.some((warning) => warning.code === "POSSIBLE_FALL_IMPACT");
  let riskScore = clinicalEligible ? Math.min(100, factors.reduce((sum, factor) => sum + factor.points, 0)) : null;
  if (possibleFallWarning && clinicalEligible) {
    riskScore = Math.max(riskScore ?? 0, 75);
  }
  const riskLevel: MetricRiskLevel = riskScore === null
    ? "INSUFFICIENT_DATA"
    : warnings.some(w => w.severity === "HIGH")
      ? "HIGH"
    : riskScore >= 50
      ? "HIGH"
      : riskScore >= 25 || warnings.some(w => w.requiresHumanConfirmation && w.severity === "WATCH")
        ? "WATCH"
        : "STABLE";

  const metrics: RehabMetrics = {
    movementQuality,
    generatedAt: now.toISOString(),
    clinicalEligible,
    provenance: resolveProvenance(ordered),
    dataQuality: {
      score: qualityScore,
      label: clinicalEligible ? (qualityScore >= 75 ? "GOOD" : "FAIR") : "INSUFFICIENT",
      eligibleSamples: synchronizedPairs.length * 2,
      candidateSamples: candidateAngles.length,
      meanConfidence: meanConfidence === null ? null : round(meanConfidence, 2),
      freshnessSeconds: freshnessSeconds === null ? null : round(freshnessSeconds, 0),
      synchronizedPairs: synchronizedPairs.length,
      pairGapP95Ms: pairGapP95Ms === null ? null : round(pairGapP95Ms, 0),
      observationSeconds: round(observationSeconds, 1),
      samplingRegularityPercent: round(regularity * 100, 0),
      motionPlausibilityPercent: round(plausibility * 100, 0),
      calibrationStatus,
      measurementStatus,
      reasonCodes,
      formula: "Q=25×成对置信度+20×双路配对覆盖+15×新鲜度+10×成对样本量+10×观察时长+10×采样连续性+10×动作合理性；新版双路角度还需核对归零记录与三维相对转动，分数高不代表测角准确。",
    },
    rom: {
      value: rom === null ? null : round(rom),
      minimumFlexion: minimumFlexion === null ? null : round(minimumFlexion),
      peakFlexion: peakFlexion === null ? null : round(peakFlexion),
      extensionDeficit: minimumFlexion === null ? null : round(Math.max(0, minimumFlexion)),
      targetFlexion: target,
      targetCompletionPercent: peakFlexion === null ? null : round(clamp(peakFlexion / target, 0, 1.5) * 100, 0),
      formula: "ROM=P95(屈曲角)-P05(屈曲角)；使用分位数抑制瞬时尖峰，伸直缺失=max(0,P05)。",
    },
    training: {
      repetitions,
      activeDurationSeconds: activeDurationSeconds === null ? null : round(activeDurationSeconds, 0),
      cadencePerMinute: cadence === null ? null : round(cadence),
      formula: "双路膝角经三点中值滤波后识别完整屈伸；按不重叠的 0.1 至 2 秒窗口累计膝角变化速度为 10 至 300°/秒的时间。单独转动设备不作为计时依据。",
    },
    trend: {
      recentFlexion: recentFlexion === null ? null : round(recentFlexion),
      previousFlexion: previousFlexion === null ? null : round(previousFlexion),
      changeDegrees: trendChange === null ? null : round(trendChange),
      formula: "趋势变化=最近3次手工记录均值-此前3次手工记录均值；下降≥10°触发复核。",
    },
    risk: {
      score: riskScore,
      level: riskLevel,
      factors,
      formula: "复核分数=目标差距(0-30)+伸直差距(0-15)+趋势回退(0-20)+人工疼痛记录(0-20)+重复不足(0-15)。冲击筛查命中时最低75分。复核等级取分数与人工确认提醒中较高者，不是并发症概率或医学严重程度。",
    },
    warnings,
    safetyBoundary: [
      "本结果用于康复监测与分诊提示，不构成诊断或自动处方。",
      "单传感器、配对不同步或没有完整动作周期时，系统仍保存训练记录，但结果会明确标记为低置信度或数据不足，不把技术问题算作患者风险。",
      "膝部 IMU 无法识别发热、切口渗液、单侧小腿肿痛、胸痛或呼吸困难；这些症状必须由患者主动报告并人工处置。",
      "较强晃动规则仅是同一设备内的实验性冲击筛查；设备安装位置和动作场景不同，必须经过真实人群验证后才能升级为正式告警。",
      "当前网关角度仍是双传感器 Pitch 差值预览；在四元数相对姿态和功能轴校准落地前，本结果只用于训练监测，不作为临床量角器替代。",
    ],
  };
  return { metrics, synchronizedPairs };
}

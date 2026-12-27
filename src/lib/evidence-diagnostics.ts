import type { LocalEvidencePackage } from "./evidence-package";
import { imuDiagnostics, isCorruptSixAxisFrame, summarizeImuHealth } from "./imu-health";
import { gravityTiltFlexion } from "./pose-consistency";
import { detectPossibleFallImpact, matchSensorFrames } from "./rehab-metrics";

type Sample = LocalEvidencePackage["samples"][number];

export function quantiles(values: number[]) {
  const sorted = [...values].sort((a, b) => a - b);
  return (p: number) => {
    if (!sorted.length) return null;
    const index = (sorted.length - 1) * p;
    const low = Math.floor(index);
    return sorted[low] + (sorted[Math.ceil(index)] - sorted[low]) * (index - low);
  };
}

function motionAxes(rows: readonly Sample[]) {
  const { deviceId, placement } = rows[0];
  const clean = rows.filter(f => !isCorruptSixAxisFrame(f));
  const energy = (axis: "gx" | "gy" | "gz") => clean.reduce((sum, f) => sum + f[axis] ** 2, 0);
  const x = energy("gx"), y = energy("gy"), z = energy("gz");
  const total = x + y + z;
  const Ex = total ? x / total : null;
  const span = (axis: "roll" | "pitch" | "yaw") => {
    const q = quantiles(rows.map(f => f[axis]));
    return q(.95)! - q(.05)!;
  };
  const roll = span("roll"), pitch = span("pitch"), yaw = span("yaw");
  return {
    deviceId, placement, sameTimestampCount: rows.length - new Set(rows.map(f => Date.parse(f.recordedAt))).size,
    Ex, Ey: total ? y / total : null, Ez: total ? z / total : null,
    roll, pitch, yaw,
    dominantAxis: !total ? null : x > Math.max(y,z) ? "Roll/X" : y > Math.max(x,z) ? "Pitch/Y"
      : z > Math.max(x,y) ? "Yaw/Z" : null,
    advice: Ex !== null && Ex >= .7
      ? "主运动轴为 Roll/X，非 Pitch。请将佩戴方向旋转 90°，使 Y/Pitch 对齐膝关节屈伸轴，重新归零后复测。" : null,
  };
}

// Local v1 evidence contains zeroed Euler angles but no calibration metadata.
// Without supplied offsets this is an identity-reference diagnostic estimate only.
type TiltOffsets = Partial<Record<Sample["placement"], { roll: number; pitch: number }>>;
export function gravityTiltDiagnostics(samples: readonly Sample[], offsets: TiltOffsets = {}) {
  const slipEvents = detectPossibleFallImpact(samples.map(s => ({
    ...s, source: "HARDWARE", patientId: "local", sessionId: "local",
  })), true).filter(e => e.slip).map(e => ({ placement: e.placement, recordedAt: new Date(e.at).toISOString() }));
  const cutoff = slipEvents.length ? Date.parse(slipEvents[0].recordedAt) - 300 : Infinity;
  const clean = samples.filter(s => !isCorruptSixAxisFrame(s) && Date.parse(s.recordedAt) <= cutoff);
  const pose = (s: Sample) => {
    const zero = offsets[s.placement];
    return { roll: s.roll, pitch: s.pitch, zeroKey: JSON.stringify(["legacy", zero?.roll ?? 0, zero?.pitch ?? 0, 0]) };
  };
  const angles = matchSensorFrames(clean).map(({ thigh, shank }) => gravityTiltFlexion(pose(thigh), pose(shank)))
    .filter((v): v is number => v !== null);
  const q = quantiles(angles);
  return { cleanGravityTiltRomDeg: angles.length >= 2 ? q(.95)! - q(.05)! : null, slipEvents };
}

// Validated evidence is chronological. Keep placement changes isolated just as imu-health does.
export function evidenceDiagnostics(samples: readonly Sample[], offsets?: TiltOffsets) {
  const groups = new Map<string, Sample[]>();
  for (const sample of samples) {
    const key = sample.placement + ":" + sample.deviceId;
    const rows = groups.get(key) ?? [];
    rows.push(sample);
    groups.set(key, rows);
  }
  const summary = gravityTiltDiagnostics(samples, offsets);
  return Array.from(groups, ([key, rows]) => ({
    key, rows, ...summary,
    health: summarizeImuHealth(rows)[0],
    findings: imuDiagnostics(rows),
    axes: motionAxes(rows),
  }));
}

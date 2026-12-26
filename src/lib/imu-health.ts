import { Euler, Quaternion } from "three";

type Axes = Partial<Record<"ax" | "ay" | "az" | "gx" | "gy" | "gz" | "roll" | "pitch" | "yaw", number | null>>;
type Frame = Axes & {
  recordedAt: string | Date;
  deviceId?: string | null;
  placement: string;
  sessionId?: string | null;
  patientId?: string;
  placementRevision?: number;
  zeroKey?: string;
};

export function accelAllZero(f: Axes) {
  return f.ax === 0 && f.ay === 0 && f.az === 0;
}

const rad = Math.PI / 180;
type Point = { time: number; rotation: Quaternion };
type Code = "ACCEL_ALL_ZERO" | "GYRO_ZERO_POSE_MOTION";

// Input is in capture order. Never combine different devices or software zeros.
export function imuDiagnostics(frames: readonly Frame[]) {
  const streams = new Map<string, { points: Point[]; seen: Set<Code> }>();
  const findings: { code: Code; deviceId?: string | null; placement: string; recordedAt: string | Date }[] = [];
  for (const f of frames) {
    const { patientId, sessionId, placementRevision, placement, deviceId, zeroKey, recordedAt } = f;
    const key = JSON.stringify([patientId, sessionId, placementRevision, placement, deviceId, zeroKey]);
    const stream = streams.get(key) ?? { points: [] as Point[], seen: new Set<Code>() };
    streams.set(key, stream);
    const { points, seen } = stream;
    function flag(code: Code) {
      if (!seen.has(code)) findings.push({ code, placement, deviceId, recordedAt });
      seen.add(code);
    }
    if (accelAllZero(f)) flag("ACCEL_ALL_ZERO");
    if (seen.has("GYRO_ZERO_POSE_MOTION")) continue;

    const time = new Date(recordedAt).getTime();
    const { roll, pitch, yaw } = f;
    if (![f.gx, f.gy, f.gz].every(v => v != null && Math.abs(v) <= 0.1)
      || roll == null || pitch == null || yaw == null || ![time, roll, pitch, yaw].every(Number.isFinite)) {
      points.length = 0;
      continue;
    }
    const last = points.at(-1);
    if (last && (time <= last.time || time - last.time > 250)) points.length = 0;
    while (points.length && time - points[0].time > 1000) points.shift();
    // Quaternion distance uses the shortest arc even across ±180°.
    const rotation = new Quaternion().setFromEuler(new Euler(roll * rad, pitch * rad, yaw * rad, "ZYX"));
    points.push({ time, rotation });
    if (points.length < 5) continue;
    const start = points[0].rotation;
    if (start.angleTo(rotation) < 12 * rad) continue;
    // Require two intermediate orientations to exclude isolated jumps.
    let previous = 0;
    let steps = 0;
    for (const p of points) {
      const distance = start.angleTo(p.rotation);
      if (distance >= previous + 2 * rad && rotation.angleTo(p.rotation) >= 2 * rad) {
        previous = distance;
        if (++steps === 2) {
          flag("GYRO_ZERO_POSE_MOTION");
          break;
        }
      }
    }
  }
  return findings;
}

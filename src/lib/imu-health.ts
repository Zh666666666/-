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

export function isCorruptSixAxisFrame(f: Axes) {
  // Gyro clipping also covers the near-freefall (<0.02 g) torn-frame signature.
  return accelAllZero(f)
    || [f.ax, f.ay, f.az].some(v => v != null && Math.abs(v) >= 15.8)
    || [f.gx, f.gy, f.gz].some(v => v != null && Math.abs(v) >= 1980);
}

export function hasAttitudeIntegrityFailure(findings: readonly { code: string }[]) {
  return findings.some(f => f.code === "GYRO_ZERO_POSE_MOTION" || f.code === "POSE_GYRO_DIVERGENCE");
}

const rad = Math.PI / 180;
type Point = { time: number; rotation: Quaternion };
type Code = "ACCEL_ALL_ZERO" | "GYRO_ZERO_POSE_MOTION" | "POSE_GYRO_DIVERGENCE" | "GYRO_NEAR_SATURATION";

function newStream(f: Frame) {
  return {
    deviceId: f.deviceId, placement: f.placement, seen: new Set<Code>(),
    points: [] as Point[], window: [] as (Point & { speed: number })[],
    firstValid: undefined as number | undefined, firstPeak: undefined as number | undefined,
    frameCount: 0, accelAllZeroFrames: 0, zeroStarts: [] as number[], inZero: false,
    nearSaturationFrames: 0, divergenceWindows: 0,
  };
}

function divergencePeak(stream: ReturnType<typeof newStream>, point: Point, speed: number) {
  const w = stream.window;
  const last = w.at(-1);
  if (last && (point.time <= last.time || point.time - last.time > 200)) w.length = 0;
  w.push({ ...point, speed });
  if (w.length > 6) w.shift();
  const span = point.time - w[0].time;
  if (w.length < 6 || span < 400 || span > 700) return;
  const pose = w[0].rotation.angleTo(point.rotation) / rad;
  let gyro = 0, peak = 0, peakTime = 0;
  for (let i = 1; i < w.length; i++) {
    const a = w[i - 1], b = w[i];
    gyro += (a.speed + b.speed) * (b.time - a.time) / 2000;
    const step = a.rotation.angleTo(b.rotation);
    if (step > peak + 1e-9) {
      peak = step;
      peakTime = b.time;
    }
  }
  if (pose + 1e-9 >= Math.max(25, gyro + 20, gyro * 4)) return peakTime;
}

// Input is in capture order. Never combine different devices or software zeros.
function scan(frames: readonly Frame[]) {
  const streams = new Map<string, ReturnType<typeof newStream>>();
  const findings: { code: Code; deviceId?: string | null; placement: string; recordedAt: string | Date }[] = [];
  for (const f of frames) {
    const { patientId, sessionId, placementRevision, placement, deviceId, zeroKey, recordedAt } = f;
    const key = JSON.stringify([patientId, sessionId, placementRevision, placement, deviceId, zeroKey]);
    const stream = streams.get(key) ?? newStream(f);
    streams.set(key, stream);
    const { points, seen } = stream;
    function flag(code: Code) {
      if (!seen.has(code)) findings.push({ code, placement, deviceId, recordedAt });
      seen.add(code);
    }
    const time = new Date(recordedAt).getTime();
    const { roll, pitch, yaw, gx, gy, gz } = f;
    stream.frameCount++;
    const zero = accelAllZero(f);
    if (zero) {
      flag("ACCEL_ALL_ZERO");
      stream.accelAllZeroFrames++;
      if (!stream.inZero) stream.zeroStarts.push(time);
    }
    stream.inZero = zero;
    const spike = [gx, gy, gz].some(v => v != null && Number.isFinite(v) && Math.abs(v) >= 1980);
    if (spike) {
      flag("GYRO_NEAR_SATURATION");
      stream.nearSaturationFrames++;
    }
    if (roll == null || pitch == null || yaw == null || gx == null || gy == null || gz == null
      || ![time, roll, pitch, yaw, gx, gy, gz].every(Number.isFinite)) {
      stream.window.length = 0;
      points.length = 0;
      continue;
    }
    const rotation = new Quaternion().setFromEuler(new Euler(roll * rad, pitch * rad, yaw * rad, "ZYX"));
    if (zero || spike) {
      stream.window.length = 0;
    } else {
      stream.firstValid ??= time;
      if (time - stream.firstValid >= 3000) {
        const peak = divergencePeak(stream, { time, rotation }, Math.hypot(gx, gy, gz));
        if (peak !== undefined) {
          stream.divergenceWindows++;
          // Overlapping windows containing the same isolated jump cannot confirm it.
          stream.firstPeak ??= peak;
          if (peak !== stream.firstPeak) flag("POSE_GYRO_DIVERGENCE");
        }
      }
    }
    if (seen.has("GYRO_ZERO_POSE_MOTION") || [gx, gy, gz].some(v => Math.abs(v) > .1)) {
      points.length = 0;
      continue;
    }
    const last = points.at(-1);
    if (last && (time <= last.time || time - last.time > 250)) points.length = 0;
    while (points.length && time - points[0].time > 1000) points.shift();
    // Quaternion distance uses the shortest arc even across ±180°.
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
  return { findings, streams };
}

export function imuDiagnostics(frames: readonly Frame[]) {
  return scan(frames).findings;
}

export function summarizeImuHealth(frames: readonly Frame[]) {
  return Array.from(scan(frames).streams.values(), s => {
    const intervals = s.zeroStarts.slice(1).map((t, i) => t - s.zeroStarts[i])
      .filter(ms => ms > 0).sort((a, b) => a - b);
    const n = intervals.length;
    const median = n ? (intervals[Math.floor((n - 1) / 2)] + intervals[Math.floor(n / 2)]) / 2 : null;
    const periodic = median !== null && n >= 2 && n === s.zeroStarts.length - 1
      && intervals.filter(ms => Math.abs(ms - median) <= median * .2).length >= .8 * n;
    return {
      deviceId: s.deviceId, placement: s.placement, frameCount: s.frameCount,
      accelAllZeroFrames: s.accelAllZeroFrames, accelAllZeroRatio: s.accelAllZeroFrames / s.frameCount,
      accelAllZeroSegments: s.zeroStarts.length, medianIntervalMs: median,
      periodicity: periodic ? "PERIODIC_ACCEL_ALL_ZERO" : null,
      nearSaturationFrames: s.nearSaturationFrames, divergenceWindows: s.divergenceWindows,
    };
  });
}

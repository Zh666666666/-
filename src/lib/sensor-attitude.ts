import { Euler, MathUtils, Matrix4, Quaternion } from "three";

// Columns are the WIT basis vectors in Three.js: +X, -Z, +Y (det = +1).
const witToWorld = new Quaternion().setFromRotationMatrix(new Matrix4().set(
  1,  0, 0, 0,
  0,  0, 1, 0,
  0, -1, 0, 0,
  0,  0, 0, 1,
));

// Vertices are in WIT coordinates, so the local-to-world map is B R_wit.
// Equivalently, rotate the zero-pose model B by (B R_wit B^-1).
export function sensorAttitude(roll: number, pitch: number, yaw: number) {
  const { degToRad } = MathUtils;
  const rotation = new Euler(degToRad(roll), degToRad(pitch), degToRad(yaw), "ZYX");
  return new Quaternion().setFromEuler(rotation).premultiply(witToWorld);
}

type Angles = { roll: number; pitch: number; yaw: number };
type SensorZero = { offset: Angles; zeroGeneration: string };
export type CalibrationBaseline = { thigh: SensorZero | null; shank: SensorZero | null };

function wrap180(value: number) {
  return MathUtils.euclideanModulo(value + 180, 360) - 180;
}

// Gateways subtract each Euler component separately, before rotation composition.
export function restorePhysicalAttitude<T extends Angles>(sample: T, offset?: Angles | null) {
  if (!offset) return sample;
  return {
    ...sample,
    roll: wrap180(sample.roll + offset.roll),
    pitch: wrap180(sample.pitch + offset.pitch),
    yaw: wrap180(sample.yaw + offset.yaw),
  };
}

type SixAxis = {
  ax?: number | null;
  ay?: number | null;
  az?: number | null;
  gx?: number | null;
  gy?: number | null;
  gz?: number | null;
};

// Visual-only gravity tilt safeguard for sensors whose onboard Kalman filter lags
// after a flip (e.g., degraded 6-axis bus). Leaves healthy sensors untouched (<= 8 deg)
// and rejects torn/dynamic acceleration frames outside [0.85g, 1.18g] or > 45 deg/s.
export function correctTiltWithGravity<T extends Angles & SixAxis>(sample: T): T {
  const { ax, ay, az, gx, gy, gz } = sample;
  if (typeof ax !== "number" || typeof ay !== "number" || typeof az !== "number") return sample;
  if (!Number.isFinite(ax) || !Number.isFinite(ay) || !Number.isFinite(az)) return sample;
  const amag = Math.hypot(ax, ay, az);
  if (amag < 0.85 || amag > 1.18) return sample;
  if (typeof gx === "number" && typeof gy === "number" && typeof gz === "number"
    && Number.isFinite(gx) && Number.isFinite(gy) && Number.isFinite(gz)) {
    if (Math.hypot(gx, gy, gz) > 45) return sample;
  }

  const r = MathUtils.degToRad(sample.roll);
  const p = MathUtils.degToRad(sample.pitch);
  const cp = Math.cos(p);
  // WIT body-frame gravity from R_wit^T * (0, 0, +1): (-sin p, cos p sin r, cos p cos r).
  const gxPred = -Math.sin(p);
  const gyPred = cp * Math.sin(r);
  const gzPred = cp * Math.cos(r);
  const dot = MathUtils.clamp((gxPred * ax + gyPred * ay + gzPred * az) / amag, -1, 1);
  const discrepancyDeg = MathUtils.radToDeg(Math.acos(dot));
  if (discrepancyDeg <= 8) return sample;

  const accRoll = MathUtils.radToDeg(Math.atan2(ay, az));
  const accPitch = MathUtils.radToDeg(Math.atan2(-ax, Math.hypot(ay, az)));
  return {
    ...sample,
    roll: wrap180(accRoll),
    pitch: wrap180(accPitch),
  };
}

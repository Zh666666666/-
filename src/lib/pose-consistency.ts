import { Euler, Quaternion } from "three";
import type { SensorSampleItem } from "./rehab";

type Pose = Partial<Pick<SensorSampleItem, "roll" | "pitch" | "yaw" | "zeroKey" | "angleVersion">>;
type Pair = { thigh: Pose; shank: Pose; flexionAngle: number };
const rad = Math.PI / 180;

function rotation(roll: number, pitch: number, yaw: number) {
  return new Quaternion().setFromEuler(new Euler(roll * rad, pitch * rad, yaw * rad, "ZYX"));
}

// The gateway subtracts Euler offsets individually. Restore them BEFORE composing rotations.
function offset(key?: string, strict = false): [number, number, number] | null {
  if (!key) return null;
  try {
    const data: unknown = JSON.parse(key);
    if (!Array.isArray(data) || data.length !== 4 || data[0] === "raw"
      || (strict && (typeof data[0] !== "string" || !/^(legacy|[a-f0-9-]{36})$/.test(data[0])))
      || !data.slice(1).every(n => typeof n === "number" && Math.abs(n) <= 180)) return null;
    return [data[1], data[2], data[3]];
  } catch {
    return null;
  }
}

function restore({ roll, pitch, yaw }: Pose, zero: [number, number, number]) {
  if (roll == null || pitch == null || yaw == null
    || ![roll, pitch, yaw].every(n => Math.abs(n) <= 180)) return null;
  return rotation(roll + zero[0], pitch + zero[1], yaw + zero[2]);
}

function tiltChange({ roll, pitch }: Pose, [r, p]: [number, number, number]) {
  if (typeof roll !== "number" || typeof pitch !== "number"
    || !(Math.abs(roll) <= 180 && Math.abs(pitch) <= 180)) return null;
  return rotation(r, p, 0).invert().multiply(rotation(roll + r, pitch + p, 0));
}

function tiltSolver(thigh: Pose, shank: Pose) {
  const upper = offset(thigh.zeroKey, true), lower = offset(shank.zeroKey, true);
  if (!upper || !lower) return null;
  return (t: Pose, s: Pose) => {
    const a = tiltChange(t, upper), b = tiltChange(s, lower);
    return a && b ? a.angleTo(b) / rad : null;
  };
}

export function gravityTiltFlexion(thigh: Pose, shank: Pose) {
  return tiltSolver(thigh, shank)?.(thigh, shank) ?? null;
}

// Validate the reported gateway angles before using the reconstructed values.
export function verifyGravityTilt(pairs: Pair[]): number[] | "POSE_ZERO_REQUIRED" | "POSE_INCOMPLETE" | "POSE_DISAGREEMENT" {
  if (!pairs.length) return [];
  const first = pairs[0];
  const solve = tiltSolver(first.thigh, first.shank);
  if (!solve) return "POSE_ZERO_REQUIRED";
  const angles: number[] = [];
  let consecutive = 0;
  for (const { thigh, shank, flexionAngle } of pairs) {
    if (thigh.zeroKey !== first.thigh.zeroKey || shank.zeroKey !== first.shank.zeroKey) return "POSE_ZERO_REQUIRED";
    const angle = solve(thigh, shank);
    if (angle === null || !Number.isFinite(flexionAngle)) return "POSE_INCOMPLETE";
    if (Math.abs(angle - flexionAngle) > 6 + 1e-9) return "POSE_DISAGREEMENT";
    consecutive = Math.abs(shank.roll! - thigh.roll!) > 45 ? consecutive + 1 : 0;
    if (consecutive >= 3) return "POSE_DISAGREEMENT";
    angles.push(angle);
  }
  return angles;
}

// Call after measurementIssue: one zero per placement. Relative rotation is NOT knee flexion.
// A large disagreement can disprove the single-axis approximation, never validate anatomy.
export function poseIssue(pairs: Pair[]) {
  const first = pairs[0];
  if (!first || !first.thigh.angleVersion) return null;
  if (first.thigh.angleVersion === "gravity-tilt-v2") {
    const result = verifyGravityTilt(pairs);
    return Array.isArray(result) ? null : result;
  }
  const upper = offset(first.thigh.zeroKey);
  const lower = offset(first.shank.zeroKey);
  if (!upper || !lower) return "POSE_ZERO_REQUIRED";
  const reference = rotation(...upper).invert().multiply(rotation(...lower));
  let consecutive = 0;
  let mismatches = 0;
  for (const pair of pairs) {
    const thigh = restore(pair.thigh, upper);
    const shank = restore(pair.shank, lower);
    if (!thigh || !shank || !Number.isFinite(pair.flexionAngle)) return "POSE_INCOMPLETE";
    const change = reference.angleTo(thigh.invert().multiply(shank)) / rad;
    const error = Math.abs(change - pair.flexionAngle);
    if (error > 6) {
      mismatches++;
      consecutive++;
      if (pairs.length === 1 || error > 15 || consecutive >= 3) return "POSE_DISAGREEMENT";
    } else consecutive = 0;
  }
  return mismatches >= 3 && mismatches >= pairs.length * 0.1 ? "POSE_DISAGREEMENT" : null;
}

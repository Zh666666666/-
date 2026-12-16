import { Euler, Quaternion } from "three";
import type { SensorSampleItem } from "./rehab";

type Pose = Partial<Pick<SensorSampleItem, "roll" | "pitch" | "yaw" | "zeroKey" | "angleVersion">>;
type Pair = { thigh: Pose; shank: Pose; flexionAngle: number };
const rad = Math.PI / 180;

function rotation(roll: number, pitch: number, yaw: number) {
  return new Quaternion().setFromEuler(new Euler(roll * rad, pitch * rad, yaw * rad, "ZYX"));
}

// The gateway subtracts Euler offsets individually. Restore them BEFORE composing rotations.
function offset(key?: string): [number, number, number] | null {
  if (!key) return null;
  try {
    const data: unknown = JSON.parse(key);
    if (!Array.isArray(data) || data.length !== 4 || data[0] === "raw"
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

// Call after measurementIssue: one zero per placement. Relative rotation is NOT knee flexion.
// A large disagreement can disprove the single-axis approximation, never validate anatomy.
export function poseIssue(pairs: Pair[]) {
  const first = pairs[0];
  if (!first || !first.thigh.angleVersion) return null;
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

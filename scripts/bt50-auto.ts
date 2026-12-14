import { Quaternion, Vector3 } from "three";
import { Hinge } from "./bt50-hinge";

const rad = Math.PI / 180;
type State = "unknown-mount" | "learning" | "tracking" | "gap" | "off-axis" | "drift" | "invalid";

// Offline hypothesis: a keyed thigh bracket supplies an approximate, signed axis.
// Output is relative to the observed starting posture, never anatomical extension.
export class AutoHinge {
  private readonly prior: Vector3 | null;
  private start?: Quaternion;
  private last?: number;
  private peak?: Quaternion;
  private peakDegrees = 0;
  private bends: Quaternion[] = [];
  private hinge?: Hinge;
  private departed?: number;
  private returning = false;
  private extreme = 0;
  private peakAt = 0;
  private troughAt = 0;
  private returnSince?: number;
  private cycleStart?: number;
  // One-update event. Only a full cycle bracketed by observed returns is summarized.
  completed?: { from: number; to: number; peakAt: number; relativePeak: number };
  private crown = 0;
  state: State = "learning";

  constructor(axis: Vector3 | null) {
    this.prior = axis && Number.isFinite(axis.length()) && axis.length() > 0 ? axis.clone().normalize() : null;
    if (!this.prior) this.state = "unknown-mount";
  }

  private reset(state: State) {
    this.completed = undefined;
    this.state = state;
    this.start = this.last = this.peak = this.hinge = this.departed = undefined;
    this.peakDegrees = 0;
    this.bends = [];
    return null;
  }

  // Call from the replay clock even when no further pair arrives.
  tick(ms: number) {
    if (this.last !== undefined && ms - this.last > 200) this.reset("gap");
    return this.state;
  }

  update(ms: number, thigh: Quaternion, shank: Quaternion) {
    this.completed = undefined;
    // A fault requires a fresh session; silently rebasing could turn a bent pose into zero.
    if (!this.prior || (this.state !== "learning" && this.state !== "tracking")) return null;
    if (!Number.isFinite(ms) || ![thigh, shank].every(q => Math.abs(q.lengthSq() - 1) < 0.001)) {
      return this.reset("invalid");
    }
    if (this.last !== undefined && (ms <= this.last || ms - this.last > 200)) return this.reset("gap");
    this.last = ms;
    // Inverse relative pose makes Hinge's rest-relative axis live in the thigh frame.
    const pose = shank.clone().invert().multiply(thigh).normalize();
    this.start ??= pose.clone();
    const delta = this.start.clone().invert().multiply(pose);
    const v = new Vector3(delta.x, delta.y, delta.z).multiplyScalar(delta.w < 0 ? -1 : 1);
    const along = this.prior.dot(v);
    const angle = 2 * Math.atan2(along, Math.abs(delta.w)) / rad;
    const residual = v.addScaledVector(this.prior, -along).length();
    if (angle < -5 || angle > 135 || residual > Math.sin(5 * rad)) return this.reset("off-axis");
    if (angle > 5) this.departed ??= ms;
    if (this.departed !== undefined && ms - this.departed > 8000) return this.reset("drift");
    if (this.hinge) {
      if (angle <= 4) this.departed = undefined;
      const value = this.hinge.measure(pose);
      if (value === null) return this.reset("invalid");
      // Check a completed return, not every low reading during the descent.
      // A changed endpoint may be real motion or slip: suspend, never re-zero.
      if (value < -1.5) return this.reset("drift");
      if (this.cycleStart === undefined && Math.abs(value) <= 1.5) this.cycleStart = ms;
      if (this.returning) {
        // Tiny changes to the minimum must not restart a continuous stay in the rest band.
        if (Math.abs(value) <= 1.5) this.returnSince ??= ms;
        else this.returnSince = undefined;
        if (value < this.extreme) {
          this.extreme = value;
          this.troughAt = ms;
        }
        if (value - this.extreme >= 2 || (this.returnSince !== undefined && ms - this.returnSince >= 400)) {
          if (this.extreme > 1.5) return this.reset("drift");
          if (this.cycleStart !== undefined && this.cycleStart < this.peakAt) {
            this.completed = { from: this.cycleStart, to: this.troughAt,
              peakAt: this.peakAt, relativePeak: this.crown };
          }
          this.cycleStart = this.troughAt;
          this.returning = false;
          this.returnSince = undefined;
          this.extreme = value;
        }
      } else {
        if (value > this.extreme) {
          this.extreme = value;
          this.peakAt = ms;
        }
        if (this.extreme > 20 && this.extreme - value >= 5) {
          this.crown = this.extreme;
          this.troughAt = ms;
          this.returning = true;
          this.returnSince = Math.abs(value) <= 1.5 ? ms : undefined;
          this.extreme = value;
        }
      }
      return Math.max(0, value);
    }
    this.state = "learning";
    if (angle > this.peakDegrees) {
      this.peakDegrees = angle;
      this.peak = pose;
    }
    if (angle > 4 || this.departed === undefined) return null;
    if (this.peak && this.peakDegrees >= 25 && ms - this.departed >= 600) {
      const axis = this.start.clone().invert().multiply(this.peak);
      const direction = new Vector3(axis.x, axis.y, axis.z).multiplyScalar(axis.w < 0 ? -1 : 1);
      if (direction.angleTo(this.prior) > 5 * rad) return this.reset("off-axis");
      this.bends.push(this.peak);
    }
    this.departed = this.peak = undefined;
    this.peakDegrees = 0;
    if (this.bends.length === 2) {
      try {
        this.hinge = new Hinge(this.start, this.bends);
        this.state = "tracking";
      } catch {
        return this.reset("invalid");
      }
    }
    return null;
  }
}

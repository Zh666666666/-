import { Quaternion, Vector3 } from "three";

// Offline hypothesis: known fixed output period, ordered notifications and a
// shared time origin at startup. Relative delay growth is not a fixed offset.
export class CadenceClock {
  private first?: number;
  private last?: number;
  private index = 0;
  private failed = false;

  constructor(private readonly period: number, private readonly startupLag: number | null) {
    if (!Number.isInteger(period) || period < 10 || period > 100) throw new Error("Invalid period");
    if (startupLag === null || !Number.isInteger(startupLag) || startupLag < 0 || startupLag > 110) this.failed = true;
  }

  correct(timestamp: number) {
    if (this.failed || this.startupLag === null) return null;
    timestamp -= this.startupLag;
    const elapsed = this.last === undefined ? this.period : timestamp - this.last;
    const target = (this.first ?? timestamp) + this.index * this.period;
    // A dropped frame or a clock step makes sequence-based reconstruction unsafe.
    if (!Number.isSafeInteger(timestamp) || timestamp < 0 || Math.abs(elapsed - this.period) >= this.period / 2
        || Math.abs(target - timestamp) > 120) {
      this.failed = true;
      return null;
    }
    // Refine the origin during startup from the earliest observed arrivals.
    // A late packet must not pull the inferred capture time forward.
    if (this.index < 12) this.first = Math.min(this.first ?? timestamp, timestamp - this.index * this.period);
    this.last = timestamp;
    return Math.min(timestamp, (this.first ?? timestamp) + this.index++ * this.period);
  }
}

// Keyed mounts only: local +Y is the thigh hinge and local +Z is the shank
// long axis. Axial twist cannot change the direction of that long axis.
export class SagittalProjection {
  private initial?: number;
  private failed = false;
  private readonly axis = new Vector3(0, 1, 0);

  constructor(private readonly keyed: boolean) {}

  measure(thigh: Quaternion, shank: Quaternion) {
    if (this.failed || !this.keyed) return null;
    if (![thigh, shank].every(q => Math.abs(q.lengthSq() - 1) < 0.001)) {
      this.failed = true;
      return null;
    }
    const direction = new Vector3(0, 0, 1).applyQuaternion(shank.clone().normalize())
      .applyQuaternion(thigh.clone().normalize().invert()).normalize();
    if (Math.abs(direction.y) > Math.sin(10 * Math.PI / 180)) {
      this.failed = true;
      return null;
    }
    const angle = Math.atan2(direction.x, direction.z);
    this.initial ??= angle;
    return new Quaternion().setFromAxisAngle(this.axis, angle - this.initial);
  }
}

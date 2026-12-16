import { Quaternion, Vector3 } from "three";

// Offline only. Bend poses must be independently identified, not chosen by angle magnitude.
export class Hinge {
  private readonly zero: Quaternion;
  private readonly axis: Vector3;

  constructor(rest: Quaternion, bends: Quaternion[]) {
    if (bends.length < 2) throw new Error("Missing calibration repetitions");
    this.zero = rest.clone().invert();
    const axes: Vector3[] = [];
    for (const bent of bends) {
      const delta = this.zero.clone().multiply(bent).normalize();
      const magnitude = rest.angleTo(bent) * 180 / Math.PI;
      if (!Number.isFinite(magnitude) || magnitude < 15 || magnitude > 120) {
        throw new Error("Unusable calibration motion");
      }
      const axis = new Vector3(delta.x, delta.y, delta.z).normalize().multiplyScalar(Math.sign(delta.w));
      if (axes.some(other => other.angleTo(axis) > 5 * Math.PI / 180)) {
        throw new Error("Inconsistent calibration axes");
      }
      axes.push(axis);
    }
    this.axis = axes.reduce((sum, axis) => sum.add(axis), new Vector3()).normalize();
  }

  // Project onto the learned axis, not the magnitude of all relative rotation.
  measure(relative: Quaternion) {
    const q = this.zero.clone().multiply(relative).normalize();
    const along = this.axis.dot(new Vector3(q.x, q.y, q.z));
    if (!(Math.hypot(along, q.w) > 1e-6)) return null;
    const degrees = 2 * Math.atan2(along, q.w) * 180 / Math.PI;
    return (degrees + 540) % 360 - 180;
  }
}

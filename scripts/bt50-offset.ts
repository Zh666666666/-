import { Quaternion } from "three";

type Reading = { at: number; pose: Quaternion };

// Offline only. Requires a separate rigid-body movement segment, not ordinary knee bends.
// The relative orientation is unknown but should be constant when time is aligned.
export function estimateOffset(upper: Reading[], lower: Reading[]) {
  for (const stream of [upper, lower]) {
    if (stream.length < 40 || stream.some(({ at, pose }, i) =>
      !Number.isSafeInteger(at) || !(Math.abs(pose.lengthSq() - 1) < 0.001) ||
      (i && (at <= stream[i - 1].at || at - stream[i - 1].at > 150)))) return null;
  }
  const observations = upper.filter(p => p.at >= lower[0].at + 120 && p.at <= lower[lower.length - 1].at - 120);
  if (observations.length < 40) return null;
  function error(lag: number) {
    let j = 0;
    const relative = observations.map(p => {
      const t = p.at + lag;
      while (lower[j + 1].at < t) j++;
      const a = lower[j], b = lower[j + 1];
      return p.pose.clone().invert().multiply(a.pose.clone().slerp(b.pose, (t - a.at) / (b.at - a.at)));
    });
    const avg = new Quaternion(0, 0, 0, 0);
    for (const q of relative) {
      const sign = relative[0].dot(q) < 0 ? -1 : 1;
      avg.set(avg.x + sign*q.x, avg.y + sign*q.y, avg.z + sign*q.z, avg.w + sign*q.w);
    }
    avg.normalize();
    return Math.sqrt(relative.reduce((n, q) => n + avg.angleTo(q) ** 2, 0) / relative.length) * 180 / Math.PI;
  }
  const scores = Array.from({ length: 241 }, (_, i) => ({ lag: i - 120, rms: error(i - 120) }));
  scores.sort((a, b) => a.rms - b.rms);
  const best = scores[0];
  if (Math.abs(best.lag) > 110 || best.rms > 1 ||
    scores.some(s => Math.abs(s.lag - best.lag) >= 15 && s.rms < best.rms + 0.4)) return null;
  return best.lag;
}

import assert from "node:assert/strict";
import { Quaternion, Vector3 } from "three";
import { AutoHinge } from "./bt50-auto";

const rad = Math.PI / 180;
const x = new Vector3(1, 0, 0);
const y = new Vector3(0, 1, 0);
const z = new Vector3(0, 0, 1);
const rot = (axis: Vector3, degrees: number) => new Quaternion().setFromAxisAngle(axis, degrees * rad);
type Wear = {
  tilt?: number; initial?: number; move?: boolean; seconds?: number;
  slip?: number; drift?: number; twist?: number; noise?: number; end?: number; incomplete?: boolean;
};
const rows: object[] = [];
function trial(name: string, options: Wear = {}) {
  const { tilt = 0, initial = 0, move = false, seconds = 12, slip = 0,
    drift = 0, twist = 0, noise = 0 } = options;
  const h = new AutoHinge(new Vector3(0, -1, 0));
  const mount = rot(z, tilt);
  let count = 0, unsafe = 0, maxError = 0, stopped: number | null = null;
  let peak = 0;
  const summaries: number[] = [];
  for (let i = 0; i <= seconds * 20; i++) {
    const t = i / 20;
    const pulse = (1 - Math.cos(Math.min(t, options.end ?? seconds) * Math.PI / 2)) / 2;
    const actual = initial + 85 * pulse + (options.incomplete && t > 10 ? 4 * (1 - pulse) : 0);
    const base = move ? rot(z, 40 * Math.sin(t)).multiply(rot(x, 23 * Math.cos(t))) : new Quaternion();
    const thigh = base.clone().multiply(mount);
    const elapsed = Math.max(0, t - 8);
    const shift = slip * Math.min(1, elapsed / 12) + drift * elapsed / 60;
    const shank = base.multiply(rot(y, actual + shift + noise * Math.sin(11 * t)))
      .multiply(rot(z, pulse * twist));
    const angle = h.update(i * 50, thigh, shank);
    if (h.completed) {
      assert.ok(h.completed.from < h.completed.peakAt && h.completed.peakAt < h.completed.to);
      summaries.push(h.completed.relativePeak);
    }
    if (h.state !== "learning" && h.state !== "tracking") stopped ??= t;
    if (t < 8 || angle === null) continue;
    count++;
    const error = Math.abs(angle - (actual - initial));
    if (error > 3) unsafe++;
    maxError = Math.max(maxError, error);
    peak = Math.max(peak, angle);
  }
  const total = (seconds - 8) * 20 + 1;
  rows.push({ name, state: h.state, stopped, outputs: count, total, summaries: summaries.length,
    maxRelativeError: count ? +maxError.toFixed(3) : null, over3: unsafe,
    relativePeak: count ? +peak.toFixed(2) : null, truePeak: 85 + initial });
  return { state: h.state, count, total, maxError, unsafe, peak, stopped, summaries };
}

function full(result: ReturnType<typeof trial>) {
  assert.equal(result.count, result.total);
  assert.ok(result.maxError < 0.3);
}
for (const tilt of [0, 5, 10, 20, 30, -5, -10, -20, -30]) {
  const result = trial("mount " + tilt, { tilt });
  if (Math.abs(tilt) <= 5) full(result);
  else assert.equal(result.count, 0);
}
for (const initial of [10, 20, 30]) {
  const result = trial("start " + initial, { initial, seconds: 13, end: 12 });
  full(result);
  assert.equal(result.summaries.length, 1);
  assert.ok(Math.abs(result.summaries[0] - 85) < 0.01);
}
full(trial("whole body", { move: true }));
assert.equal(trial("twist", { move: true, twist: 25 }).count, 0);
for (const slip of [12, -12]) {
  const result = trial("slip " + slip, { slip, seconds: 32 });
  assert.equal(result.state, "drift");
  assert.ok(result.stopped !== null && result.stopped <= 12.5);
  assert.equal(result.summaries.length, 0);
}
assert.equal(trial("stop bent", { end: 10 }).summaries.length, 0);
assert.equal(trial("short return", { incomplete: true, seconds: 13 }).summaries.length, 0);
const stable = trial("30 min stable", { seconds: 1800, move: true, noise: 0.25 });
full(stable);
assert.equal(stable.summaries.length, 447);
const tail = trial("30 min plus rest", { seconds: 1801, end: 1800, move: true, noise: 0.25 });
assert.equal(tail.summaries.length, 448);
assert.ok(tail.summaries.every(p => Math.abs(p - 85) < 0.3));
const slow = trial("30 min slow drift", { seconds: 1800, drift: 0.25 });
assert.equal(slow.state, "drift");
assert.equal(slow.unsafe, 0);
assert.ok(slow.summaries.length > 0 && slow.summaries.every(p => Math.abs(p - 85) < 2));
console.table(rows);
// Same observed rotation can be produced by true motion or a slipping strap.
const observed = poseWithSlip(85, 0);
assert.ok(observed.angleTo(poseWithSlip(75, 10)) < 1e-6);
function poseWithSlip(flexion: number, slip: number) {
  return rot(y, flexion).multiply(rot(y, slip));
}
console.log("Synthetic wear checks passed:", rows.length);

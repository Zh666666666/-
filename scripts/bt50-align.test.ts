import assert from "node:assert/strict";
import test from "node:test";
import { Quaternion, Vector3 } from "three";
import { PairClock, type Packet, type Side } from "./bt50-align";
import { AutoHinge } from "./bt50-auto";

const binding = { patient: "sim", session: "one", revision: 1, THIGH: "T", SHANK: "S" };
const y = new Vector3(0, 1, 0);
const rotate = (deg: number) => new Quaternion().setFromAxisAngle(y, deg * Math.PI / 180);
const angle = (a: Quaternion, b: Quaternion) => a.angleTo(b) * 180 / Math.PI;
function packet(side: Side, at: number, pose = rotate(0)): Packet {
  return { ...binding, side, device: binding[side], at, pose };
}

function replay(upperHz: number, lowerHz: number, options: {
  whole?: boolean; seconds?: number; drift?: number; tilt?: number; loss?: boolean; noise?: number;
} = {}) {
  const end = (options.seconds ?? 24) * 1000;
  const truth = (t: number) => options.whole ? 0 : 45 * (1 - Math.cos(Math.min(t, end) * Math.PI / 2000));
  const mount = new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), (options.tilt ?? 0) * Math.PI / 180);
  const auto = new AutoHinge(y.clone().negate());
  let max = 0, raw = 0, pairs = 0, misses = 0, reps = 0, previews = 0, worst = 0;
  let last = -1;
  const clock = new PairClock(binding, 0, (t, a, b) => {
    assert.ok(t > last);
    last = t;
    pairs++;
    max = Math.max(max, Math.abs(angle(a.clone().multiply(mount.clone().invert()), b) - truth(t)));
    const value = auto.update(t, a, b);
    if (value !== null) {
      previews++;
      worst = Math.max(worst, Math.abs(value - truth(t)));
    }
    if (auto.completed) reps++;
  }, t => { misses++; auto.tick(t); });

  // Generate independent streams, then deliver in arrival order, not capture order.
  let latestThigh: Quaternion | undefined;
  let duplicates = 0;
  const pending: { arrival: number; sample: Packet }[] = [];
  function flush(to: number) {
    pending.sort((a, b) => a.arrival - b.arrival);
    while (pending.length && pending[0].arrival <= to) {
      const { arrival, sample } = pending.shift()!;
      if (sample.side === "THIGH") latestThigh = sample.pose;
      else if (latestThigh) raw = Math.max(raw, Math.abs(angle(latestThigh, sample.pose) - truth(sample.at)));
      assert.ok(clock.receive(sample, arrival));
      if (arrival % 7 === 0) {
        assert.equal(clock.receive(sample, arrival), false);
        duplicates++;
      }
    }
    clock.tick(to);
  }
  for (let t = 0; t <= end + 1000; t++) {
    for (const side of ["THIGH", "SHANK"] as const) {
      const period = 1000 / (side === "THIGH" ? upperHz : lowerHz);
      const offset = side === "THIGH" ? 0 : 13;
      if (t < offset || (t - offset) % period !== 0) continue;
      const index = (t - offset) / period;
      if (options.loss && index % 47 === 28) continue;
      const pose = rotate(65 * Math.sin(t / 450));
      if (side === "THIGH") pose.multiply(mount);
      else pose.multiply(rotate(truth(t) + (options.drift ?? 0) * Math.max(0, t - 8000) / 60000
        + (options.noise ?? 0) * Math.sin(t / 73)));
      const delay = side === "THIGH" ? 15 + index * 43 % 64 : 5 + index * 29 % 48;
      pending.push({ arrival: t + delay, sample: packet(side, t, pose) });
    }
    if (t % 100 === 0) flush(t);
  }
  flush(end + 1200);
  assert.ok(duplicates > 0);
  console.log(upperHz, lowerHz, options, JSON.stringify({max, raw, pairs, misses, reps, previews, worst, high: clock.highWater, state: auto.state}));
  return { max, raw, pairs, misses, reps, previews, worst, high: clock.highWater, state: auto.state };
}

for (const [upper, lower] of [[10, 50], [50, 10], [20, 50], [50, 20]]) {
  test("asynchronous " + upper + "/" + lower + " Hz", () => {
    const bend = replay(upper, lower);
    assert.ok(bend.max < 1 && bend.worst < 1 && bend.previews > 300);
    assert.equal(bend.reps, 4);
    const whole = replay(upper, lower, { whole: true });
    assert.ok(whole.raw > 3 && whole.max < 1);
    assert.equal(whole.reps, 0);
    assert.equal(whole.previews, 0);
  });
}

test("reordered packets, duplicate, stale, wrong binding and closed session", () => {
  const out: number[] = [];
  const clock = new PairClock(binding, 0, (_, a, b) => out.push(Math.round(angle(a, b))), () => {});
  const s = packet("SHANK", 0);
  for (const change of [{ session: "old" }, { patient: "other" }, { device: "T" },
    { revision: 0 }, { at: 1 }, { at: -1 }, { pose: new Quaternion(0, 0, 0, 0) }]) {
    assert.equal(clock.receive({ ...s, ...change }, 0), false);
  }
  assert.ok(clock.receive(packet("SHANK", 100, rotate(40)), 100));
  assert.ok(clock.receive(s, 115));
  assert.equal(clock.receive({ ...s, pose: rotate(90) }, 116), false);
  for (const t of [0, 100]) assert.ok(clock.receive(packet("THIGH", t), 120));
  clock.tick(300);
  assert.deepEqual(out, [0, 20, 40]);
  assert.equal(clock.receive(s, 310), false);
  clock.close();
  assert.equal(clock.receive(packet("SHANK", 320), 320), false);
  clock.tick(500);
  assert.equal(out.length, 3);
});

test("no extrapolation across a missing sensor or simultaneous outage", () => {
  for (const missing of ["THIGH", "SHANK", "both"]) {
    const auto = new AutoHinge(y.clone().negate());
    const paired: number[] = [];
    const clock = new PairClock(binding, 0, (at, a, b) => {
      paired.push(at);
      auto.update(at, a, b);
    }, at => auto.tick(at));
    for (let t = 0; t <= 1000; t += 50) {
      for (const side of ["THIGH", "SHANK"] as const) {
        if (t > 200 && t < 800 && (side === missing || missing === "both")) continue;
        clock.receive(packet(side, t), t);
      }
      clock.tick(t);
    }
    assert.deepEqual(paired, [0, 50, 100, 150, 200, 800]);
    assert.equal(auto.state, "gap");
  }
});

test("intermittent losses do not duplicate cycles", () => {
  const result = replay(20, 50, { loss: true });
  assert.equal(result.reps, 4);
  assert.ok(result.misses <= 3 && result.worst < 1);
});

test("30 minutes of asynchronous motion with placement offset, jitter, loss and noise", () => {
  const result = replay(20, 50, { seconds: 1800, tilt: 3, loss: true, noise: 0.25 });
  assert.equal(result.state, "tracking");
  assert.equal(result.reps, 448);
  assert.ok(result.high <= 16 && result.misses <= 3 && result.previews > 35800);
  assert.ok(result.worst < 1);
});

test("slow drift suspends asynchronous measurement before a 3 degree error", () => {
  const result = replay(20, 50, { seconds: 1800, drift: 0.25, noise: 0.25 });
  assert.equal(result.state, "drift");
  assert.ok(result.reps > 0 && result.reps < 120);
  assert.ok(result.worst < 3 && result.high <= 16);
});

test("out-of-range mounting angle never yields training results", () => {
  const result = replay(20, 50, { tilt: 20 });
  assert.equal(result.state, "off-axis");
  assert.equal(result.previews, 0);
  assert.equal(result.reps, 0);
});

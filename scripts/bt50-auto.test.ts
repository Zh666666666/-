import assert from "node:assert/strict";
import test from "node:test";
import { Quaternion, Vector3 } from "three";
import { AutoHinge } from "./bt50-auto";

const y = new Vector3(0, 1, 0);
const rest = new Quaternion();
const pose = (degrees: number) => new Quaternion().setFromAxisAngle(y, degrees * Math.PI / 180);

function trained() {
  const h = new AutoHinge(new Vector3(0, -1, 0));
  for (let i = 0; i <= 160; i++) {
    const movement = 45 * (1 - Math.cos(i * Math.PI / 40));
    const common = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), Math.sin(i / 20));
    const shank = common.clone().multiply(pose(movement + 0.2 * Math.sin(i)));
    const result = h.update(i * 50, common, shank);
    if (i < 150) assert.equal(result, null);
  }
  assert.equal(h.state, "tracking");
  return h;
}

test("tracks after two noisy cycles with moving thigh", () => {
  const h = trained();
  assert.ok(Math.abs(h.update(8050, rest, pose(5))! - 5) < 0.3);
});

for (const [reason, time, frame] of [
  ["gap", 8201, rest],
  ["gap", 8000, rest],
  ["off-axis", 8050, new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), 0.4)],
  ["off-axis", 8050, pose(-10)],
  ["invalid", 8050, new Quaternion(NaN, 0, 0, 1)],
] as const) {
  test("stops on " + reason + " at " + time + " y=" + frame.y, () => {
    const h = trained();
    assert.equal(h.update(time, rest, frame), null);
    assert.equal(h.state, reason);
    assert.equal(h.update(time + 50, rest, rest), null);
    assert.equal(h.state, reason);
  });
}

test("prolonged departure invalidates tracking, including a long hold", () => {
  const h = trained();
  for (let i = 1; i <= 162; i++) h.update(8000 + i * 50, rest, pose(10));
  assert.equal(h.state, "drift");
});

test("continuous return waits 400 ms even with settling noise and a brief exit", () => {
  const h = trained();
  const completed: number[] = [];
  const sequence = [20, 40, 25, 10, 1, 0.9, 1.6, 0.8, 0.7, 0.6, 0.5, 0.4, 0.3, 0.2];
  sequence.forEach((degrees, i) => {
    const at = 8100 + i * 100;
    h.update(at, rest, pose(degrees));
    if (h.completed) completed.push(at);
  });
  assert.deepEqual(completed, [9200]);
});

test("timeout works without a new packet", () => {
  const h = trained();
  assert.equal(h.tick(8200), "tracking");
  assert.equal(h.tick(8201), "gap");
  assert.equal(h.update(8250, rest, rest), null);
});

test("no anatomical reference means no estimate", () => {
  const h = new AutoHinge(null);
  for (let i = 0; i < 300; i++) assert.equal(h.update(i * 50, rest, pose(i % 90)), null);
  assert.equal(h.state, "unknown-mount");
});

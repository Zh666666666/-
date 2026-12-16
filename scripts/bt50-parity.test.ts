import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { Euler, Quaternion, Vector3 } from "three";
import { Hinge } from "./bt50-hinge";
import { CadenceClock, SagittalProjection } from "./bt50-compensation";

test("arbitrary fixed mounts: confirmed bends identify a relative axis, not anatomical zero", () => {
  const rad = Math.PI / 180;
  const y = new Vector3(0, 1, 0);
  const x = new Vector3(1, 0, 0);
  for (let n = 0; n < 120; n++) {
    const upper = new Quaternion().setFromEuler(new Euler(n, n * 0.41, -n * 0.3));
    const lower = new Quaternion().setFromEuler(new Euler(-n, n * 0.17, n * 0.82));
    const initial = n % 31;
    const pose = (degrees: number, axis = y) => upper.clone().invert()
      .multiply(new Quaternion().setFromAxisAngle(y, initial * rad))
      .multiply(new Quaternion().setFromAxisAngle(axis, degrees * rad)).multiply(lower);
    const hinge = new Hinge(pose(0), [pose(35), pose(60)]);
    for (let degrees = 0; degrees <= 120; degrees += 5) {
      const estimate = hinge.measure(pose(degrees));
      assert.ok(estimate !== null && Math.abs(estimate - degrees) < 1e-6);
      const sway = hinge.measure(pose(degrees, x));
      assert.ok(sway !== null && Math.abs(sway) < 1e-6);
    }
    assert.throws(() => new Hinge(pose(0), [pose(35), pose(60, x)]));
  }
});

test("identical sensor trajectories can represent either bend or sway with unknown mounts", () => {
  const z = new Vector3(0, 0, 1);
  const turn = new Quaternion().setFromAxisAngle(z, -Math.PI / 2);
  for (let i = 0; i <= 100; i++) {
    const angle = 1 - Math.cos(i * Math.PI / 50);
    const bend = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), angle);
    const sway = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), angle);
    // A rotated body frame and compensating mounts preserve both observed orientations.
    const body = turn.clone().invert();
    assert.ok(body.clone().multiply(turn).angleTo(new Quaternion()) < 1e-6);
    assert.ok(body.multiply(sway).multiply(turn).angleTo(bend) < 1e-6);
  }
});

test("Java and TypeScript agree on estimates, rejection and recovery boundaries", () => {
  const lines: string[] = [];
  const axis = new Vector3(0, 1, 0);
  let expected = 0;
  for (const period of [10, 20, 50, 100]) {
    for (const keyed of [false, true]) {
      const clock = new CadenceClock(period, 0);
      const estimator = new SagittalProjection(keyed);
      lines.push("reset " + keyed + " " + period);
      for (let i = 0; i <= 502; i++) {
        const at = i * period + (i % 4) + (i === 501 ? period : 0);
        const corrected = clock.correct(at);
        if (i > 500) assert.equal(corrected, null);
        else assert.equal(corrected, i * period);
        lines.push("tick " + at + " " + corrected);
        const t = i / 45;
        const common = new Quaternion().setFromEuler(new Euler(t, -2*t, Math.sin(t)));
        const truth = 55 * (1 - Math.cos(t));
        const relative = new Quaternion().setFromEuler(new Euler(i === 501 ? 0.4 : 0.05*Math.sin(t),
          truth * Math.PI / 180, Math.sin(t) * 0.65, "YXZ"));
        const lower = common.clone().multiply(relative);
        const pose = estimator.measure(common, lower);
        const value = pose ? 2 * Math.atan2(pose.y, pose.w) * 180 / Math.PI : null;
        if (!keyed || i > 500) assert.equal(value, null);
        else {
          assert.ok(value !== null && Math.abs(value - truth) < 1e-7);
          assert.ok(pose && pose.angleTo(new Quaternion().setFromAxisAngle(axis, truth * Math.PI / 180)) < 1e-6);
        }
        lines.push("pose " + [...common.toArray(), ...lower.toArray()].join(" ") + " " + value);
        expected += 2;
      }
    }
  }
  const dir = mkdtempSync(join(tmpdir(), "motion-parity-"));
  try {
    execFileSync("javac", ["-d", dir, "scripts/MotionReplay.java",
      ...["MotionShadow", "MotionWindow", "KneeAngleCalculator"].map(name =>
        "mobile-gateway-android/app/src/main/java/cn/tkarehab/gateway/" + name + ".java")]);
    const count = execFileSync("java", ["-cp", dir, "cn.tkarehab.gateway.MotionReplay"],
      { input: lines.join("\n"), encoding: "utf8" });
    assert.equal(Number(count), expected);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("invalid timing and missing orientation evidence lock out the current stream", () => {
  for (const bad of [0, 9, 31, 40, NaN, Infinity]) {
    const clock = new CadenceClock(20, 0);
    assert.equal(clock.correct(0), 0);
    assert.equal(clock.correct(bad), null);
    assert.equal(clock.correct(20), null);
  }
  const estimator = new SagittalProjection(true);
  assert.equal(estimator.measure(new Quaternion(), new Quaternion(0, 0, 0, 0)), null);
  assert.equal(estimator.measure(new Quaternion(), new Quaternion()), null);
});

test("a fixed delay is indistinguishable from starting later without an independent reference", () => {
  const unknown = new CadenceClock(20, null);
  const delayed = new CadenceClock(20, 60);
  const later = new CadenceClock(20, 0);
  for (let i = 0; i < 100; i++) {
    const arrival = 60 + i * 20;
    assert.equal(unknown.correct(arrival), null);
    assert.equal(delayed.correct(arrival), i * 20);
    assert.equal(later.correct(arrival), arrival);
  }
});

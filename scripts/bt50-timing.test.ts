import assert from "node:assert/strict";
import test from "node:test";
import { Quaternion, Vector3 } from "three";
import { PairClock, type Side } from "./bt50-align";
import { AutoHinge } from "./bt50-auto";
import { estimateOffset } from "./bt50-offset";
import { CadenceClock, SagittalProjection } from "./bt50-compensation";

const x = new Vector3(1, 0, 0);
const y = new Vector3(0, 1, 0);
const z = new Vector3(0, 0, 1);
const rot = (axis: Vector3, deg: number) => new Quaternion().setFromAxisAngle(axis, deg * Math.PI / 180);
type Motion = "bend" | "whole" | "sway" | "twist" | "mixed" | "large";
type Time = "capture" | "callback" | "drifting" | "corrected" | "cadence" | "variable" | "combined";
const binding = { patient: "sim", session: "timing", revision: 1, THIGH: "T", SHANK: "S" };

function calibration(lower: boolean, delay: number, phase: number, still = false) {
  const points = [];
  for (let t = lower ? phase : 0; t < 4000; t += lower ? 20 : 50) {
    const pose = still ? new Quaternion() : rot(x, 45 * Math.sin(t / 310)).multiply(rot(z, 30 * Math.cos(t / 190)));
    if (lower) pose.multiply(rot(z, 34));
    points.push({ at: t + 10 + Math.max(0, lower ? delay : -delay) + (t * 5 + phase) % 9, pose });
  }
  return points;
}

// Two learning cycles, then four independently scored cycles and a second of rest.
function replay(mode: Motion, time: Time, delay: number, phase: number) {
  const hinge = new AutoHinge(y.clone().negate());
  const projection = new SagittalProjection(true);
  const compensate = time === "cadence" || time === "variable" || time === "combined";
  const identity = new Quaternion();
  const correction = time === "corrected" || time === "combined"
    ? estimateOffset(calibration(false, delay, phase), calibration(true, delay, phase)) : 0;
  assert.ok(correction !== null);
  const pulse = (ms: number) => (1 - Math.cos(Math.min(ms, 24000) * Math.PI / 2000)) / 2;
  const truth = (ms: number) => ["bend", "mixed", "large"].includes(mode) ? pulse(ms) * 90 : 0;
  const hits = new Set<number>();
  let wrong = 0, worst = 0, output = 0;
  const clock = new PairClock(binding, 0, (at, thigh, shank) => {
    const projected = compensate ? projection.measure(thigh, shank) : shank;
    if (!projected) {
      hinge.tick(at);
      return;
    }
    const value = hinge.update(at, compensate ? identity : thigh, projected);
    if (value !== null) {
      output++;
      worst = Math.max(worst, Math.abs(value - truth(at)));
    }
    if (!hinge.completed) return;
    const peak = hinge.completed.peakAt;
    const cycle = Math.floor(peak / 4000);
    if (truth(2000) && cycle >= 2 && cycle < 6 && !hits.has(cycle)
      && Math.abs(peak - cycle * 4000 - 2000) <= 500) hits.add(cycle);
    else wrong++;
  }, at => hinge.tick(at));
  const events = [];
  for (const side of ["THIGH", "SHANK"] as Side[]) {
    const lower = side === "SHANK";
    for (let t = lower ? phase : 0; t <= 25000; t += lower ? 20 : 50) {
      const pose = rot(z, 30 * Math.sin(t / 800)).multiply(rot(x, 20 * Math.cos(t / 600)))
        .multiply(rot(y, 60 * Math.sin(t / 440 + phase)));
      if (lower) {
        pose.multiply(rot(y, truth(t)));
        if (mode === "sway") pose.multiply(rot(x, pulse(t) * 50));
        if (mode === "twist") pose.multiply(rot(z, pulse(t) * 45));
        if (mode === "mixed" || mode === "large") {
          pose.multiply(rot(x, 3 * Math.sin(t / 530) * pulse(t)));
          pose.multiply(rot(z, (mode === "large" ? 25 : 4) * pulse(t)));
        }
      }
      const extra = Math.max(0, lower ? delay : -delay);
      const varying = time === "variable" || time === "combined";
      const growth = time === "combined" ? (lower ? 30 : 15) : extra;
      const lag = varying ? Math.round(growth * (1 - Math.cos(t / 5000)) / 2) + (time === "combined" ? extra : 0) : extra;
      const arrival = t + 10 + lag + (t * 7 + phase) % 9;
      // Shift the slower side back; never move a packet into the future.
      const at = time === "corrected" ? arrival - Math.max(0, lower ? correction : -correction)
        : time === "capture" ? t : time === "callback" || varying ? arrival :
        t + Math.round(extra * t / 25000);
      events.push({ arrival, packet: { ...binding, device: binding[side], side, at, pose } });
    }
  }
  events.sort((a,b) => a.arrival - b.arrival);
  const cadence = {
    THIGH: new CadenceClock(50, Math.max(0, -correction)),
    SHANK: new CadenceClock(20, Math.max(0, correction)),
  };
  for (const e of events) {
    const at = compensate ? cadence[e.packet.side].correct(e.packet.at) : e.packet.at;
    assert.ok(at !== null);
    assert.ok(clock.receive({ ...e.packet, at }, e.arrival));
  }
  clock.tick(25200);
  return { hits: hits.size, wrong, worst, output, state: hinge.state };
}

function trial(time: Time, delay: number, mode: Motion) {
  const rows = [0, 3, 7, 11, 15, 19].map(p => replay(mode, time, delay, p));
  const hits = rows.reduce((n, r) => n + r.hits, 0);
  const wrong = rows.reduce((n, r) => n + r.wrong, 0);
  const missed = ["bend", "mixed", "large"].includes(mode) ? 24 - hits : 0;
  const silent = rows.filter(r => !r.output).length;
  const worst = Math.max(...rows.map(r => r.worst));
  console.log(time, delay, mode, { hits, missed, wrong, silent, maxError: silent === rows.length ? null : +worst.toFixed(2) });
  return { hits, wrong, silent, worst };
}

test("capture timestamps: four scored cycles per phase and zero false cycles", () => {
  for (const mode of ["bend", "mixed", "whole", "sway", "twist", "large"] as const) {
    const r = trial("capture", 100, mode);
    assert.equal(r.wrong, 0);
    if (mode === "bend" || mode === "mixed") {
      assert.equal(r.hits, 24);
      assert.ok(r.worst < 2);
    } else {
      assert.equal(r.hits, 0);
      assert.equal(r.silent, 6);
    }
  }
});

test("characterize callback lag and clock drift separately from sampling", () => {
  for (const time of ["callback", "drifting"] as const) {
    for (const delay of [0, 20, 60, 100]) {
      for (const mode of ["bend", "mixed", "whole"] as const) {
        const r = trial(time, delay, mode);
        assert.equal(r.wrong, 0);
      }
    }
  }
});

test("rigid calibration rejects missing timing evidence", () => {
  assert.equal(estimateOffset(calibration(false, 0, 0, true), calibration(true, 60, 0, true)), null);
  assert.equal(estimateOffset([], []), null);
  const inconsistent = calibration(true, 60, 7);
  for (const p of inconsistent) p.pose.multiply(rot(y, 12 * Math.sin(p.at / 90)));
  assert.equal(estimateOffset(calibration(false, 60, 7), inconsistent), null);
  assert.equal(estimateOffset(calibration(false, 0, 0), calibration(true, 170, 0)), null);
  for (const delay of [-100, -20, 0, 20, 60, 100]) {
    const estimated = estimateOffset(calibration(false, delay, 0), calibration(true, delay, 0));
    assert.ok(estimated !== null && Math.abs(estimated - delay) <= 2);
  }
});

test("known cadence and keyed axes: drift, varying callback delay and coupled rotation", () => {
  for (const time of ["cadence", "variable", "combined"] as const) {
    for (const delay of [-100, -60, -20, 20, 60, 100]) {
      for (const mode of ["bend", "mixed", "large", "whole", "sway", "twist"] as const) {
        const r = trial(time, delay, mode);
        const moving = ["bend", "mixed", "large"].includes(mode);
        assert.equal(r.wrong, 0);
        assert.equal(r.hits, moving ? 24 : 0);
        assert.equal(r.silent, moving ? 0 : 6);
        assert.ok(r.worst < 3);
      }
    }
  }
});

test("fixed differential lag after independent calibration", () => {
  for (const delay of [-100, -60, -20, 20, 60, 100]) {
    for (const mode of ["bend", "mixed", "whole", "sway", "twist"] as const) {
      const result = trial("corrected", delay, mode);
      assert.equal(result.wrong, 0);
      assert.equal(result.hits, mode === "bend" || mode === "mixed" ? 24 : 0);
      assert.ok(result.worst < 3);
    }
  }
});

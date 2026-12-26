import assert from "node:assert/strict";
import test from "node:test";
import type { LocalEvidencePackage } from "../src/lib/evidence-package";
import { analyzeEvidencePackage } from "./analyze-evidence-package";

const iso = (ms: number) => new Date(Date.UTC(2026, 1, 1) + ms).toISOString();
function sample(placement: "THIGH" | "SHANK", ms: number, pitch = 0, yaw = 0) {
  return {
    id: placement + ms, placement, recordedAt: iso(ms), deviceId: placement, deviceName: "synthetic",
    roll: 0, pitch, yaw, ax: 0, ay: 0, az: 1, gx: 0, gy: 0, gz: 0,
  };
}

function fixture(samples: LocalEvidencePackage["samples"]): LocalEvidencePackage {
  return {
    schemaVersion: "tka-local-evidence/v1", exportedAt: iso(5000), samples, events: [],
    session: {
      id: "synthetic", subjectId: "test", status: "COMPLETED", source: "HARDWARE",
      sensorModel: "WT9011DCL-BT50", appVersion: "test", startedAt: iso(0),
      endedAt: iso(5000), endReason: "test", sampleCount: samples.length, eventCount: 0,
    },
  };
}

test("五档保持，保留有符号 Bias，按绝对误差计算 P95 和最大值", () => {
  const refs = ([0, 30, 60, 90, 110] as const).map((angleDeg, i) => ({
    angleDeg, startMs: i * 500, endMs: (i + 1) * 500,
  }));
  const pkg = fixture(refs.flatMap(({ angleDeg, startMs }, i) =>
    Array.from({ length: 10 }, (_, j) => {
      const ms = startMs + j * 50;
      return [sample("THIGH", ms, -40), sample("SHANK", ms + 8, angleDeg - 40 + [0, -2, 1, 0, 1][i])];
    }).flat()));
  const r = analyzeEvidencePackage(pkg, Object.freeze(refs.reverse()));
  assert.equal(r.summary.sampleCount, 100);
  assert.deepEqual(r.streams.THIGH, {
    count: 50, hz: 20, p50Ms: 50, p95Ms: 50, p99Ms: 50, maxGapMs: 50, gapsOver200Ms: 0, sameTimestampCount: 0,
  });
  assert.deepEqual(r.pairing, { count: 50, coverage: 1, p50Ms: 8, p95Ms: 8, maxMs: 8 });
  assert.equal(r.romDeg, 111);
  assert.equal(r.pose?.over6Ratio, 0);
  assert.deepEqual(r.reference, { count: 50, biasDeg: 0, maeDeg: .8, p95Deg: 2, maxDeg: 2 });
  assert.equal(r.segments[1].metrics?.biasDeg, -2);
  assert.ok(Object.values(r.checks).every(v => v === "通过"));
});

test("按设备区分主轴、同时间戳及工程异常，零能量不提示旋转", () => {
  const rows = Array.from({ length: 11 }, (_, i) => [
    { ...sample("THIGH", i * 100), roll: i * 10, gx: 3, gy: 1, az: i % 4 ? 1 : 0 },
    { ...sample("SHANK", i * 100, i * 5), gy: i ? 10 : -1999 },
  ]).flat();
  const r = analyzeEvidencePackage(fixture([...rows, { ...rows[21], id: "repeat" }]));
  const [x, y] = r.motionAxes;
  assert.deepEqual([x.Ex,x.Ey,x.Ez,x.roll,x.pitch,x.yaw], [.9,.1,0,90,0,0]);
  assert.match(x.advice!, /旋转 90°/);
  assert.deepEqual([x.sameTimestampCount,y.sameTimestampCount,y.dominantAxis,y.advice], [0,1,"Pitch/Y",null]);
  assert.equal(r.imuHealth[0].periodicity, "PERIODIC_ACCEL_ALL_ZERO");
  assert.equal(r.imuHealth[1].nearSaturationFrames, 1);
  const [still] = analyzeEvidencePackage(fixture([sample("THIGH", 0)])).motionAxes;
  assert.deepEqual([still.Ex, still.advice], [null,null]);
});

test("小腿断帧后重新就近配对，首对有偏航，严格区分 6°、15° 与超限", () => {
  const pkg = fixture(Array.from({ length: 10 }, (_, i) => {
    const thigh = sample("THIGH", i * 50);
    return i > 1 && i < 8 ? [thigh] : [
      thigh, sample("SHANK", i * 50 + 5, 0, 30 + (i === 0 ? 0 : i === 1 ? 6 : i === 8 ? 15 : 20)),
    ];
  }).flat());
  const r = analyzeEvidencePackage(pkg);
  assert.equal(r.streams.THIGH.gapsOver200Ms, 0);
  assert.equal(r.streams.SHANK.gapsOver200Ms, 1);
  assert.equal(r.streams.SHANK.maxGapMs, 350);
  assert.equal(r.streams.SHANK.p95Ms, 320);
  assert.equal(r.streams.SHANK.p99Ms, 344);
  assert.deepEqual(r.pairing, { count: 4, coverage: .4, p50Ms: 5, p95Ms: 5, maxMs: 5 });
  assert.equal(r.romDeg, 0);
  assert.deepEqual(r.pose, { over6Ratio: .5, over15Count: 1, maxDeg: 20 });
  assert.equal(r.reference, null);
  assert.deepEqual(r.segments, []);
  assert.equal(r.checks["偏轴筛查（>6° 占比 <10% 且无 >15°）"], "告警");
  assert.equal(r.checks["参考绝对误差 P95 ≤3°"], "不可判定");
});

test("空包、单侧及 201 ms 时差均无有效角度或参考误差", () => {
  const thigh = sample("THIGH", 0);
  for (const samples of [[], [thigh], [thigh, sample("SHANK", 201)]]) {
    const r = analyzeEvidencePackage(fixture(samples), [{ startMs: 0, endMs: 500, angleDeg: 0 }]);
    assert.equal(r.pairing.count, 0);
    assert.equal(r.pairing.p95Ms, null);
    assert.equal(r.streams.THIGH.hz, null);
    assert.equal(r.romDeg, null);
    assert.equal(r.pose, null);
    assert.equal(r.reference, null);
    assert.equal(r.segments[0].metrics, null);
    assert.equal(r.checks["参考绝对误差 P95 ≤3°"], "不可判定");
  }
});

test("200 ms 可配对，跨段的配对不用于参考，拒绝重叠段和样本计数不符的包", () => {
  const pkg = fixture([sample("THIGH", 0), sample("SHANK", 200)]);
  const ref = { startMs: 0, endMs: 200, angleDeg: 0 } as const;
  const r = analyzeEvidencePackage(pkg, [ref]);
  assert.equal(r.pairing.count, 1);
  assert.equal(r.reference, null);
  assert.throws(() => analyzeEvidencePackage(pkg, [ref, ref]));
  assert.throws(() => analyzeEvidencePackage({ ...pkg, samples: [] }));
});

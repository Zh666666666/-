import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { imuDiagnostics, summarizeImuHealth } from "../src/lib/imu-health";
import { Euler, Quaternion } from "three";
import { z } from "zod";
import {
  parseLocalEvidencePackage, summarizeEvidencePackage, type LocalEvidencePackage,
} from "../src/lib/evidence-package";

type Sample = LocalEvidencePackage["samples"][number];
type Frame = Sample & { at: number };
const rad = Math.PI / 180;
const windowMs = 200;
const targets = [0, 30, 60, 90, 110] as const;

// Both callbacks must fall in [startMs, endMs), relative to session.startedAt.
const references = z.array(z.object({
  startMs: z.number().int().nonnegative(),
  endMs: z.number().int().positive(),
  angleDeg: z.union([z.literal(0), z.literal(30), z.literal(60), z.literal(90), z.literal(110)]),
}).strict()).transform(rows => rows.sort((a, b) => a.startMs - b.startMs))
  .refine(rows => rows.every((r, i) => r.endMs > r.startMs && (!i || rows[i - 1].endMs <= r.startMs)));
export type ReferenceSegment = z.infer<typeof references>[number];

function quantiles(values: number[]) {
  const sorted = [...values].sort((a, b) => a - b);
  return (p: number) => {
    if (!sorted.length) return null;
    const index = (sorted.length - 1) * p;
    const low = Math.floor(index);
    return sorted[low] + (sorted[Math.ceil(index)] - sorted[low]) * (index - low);
  };
}

function stream(frames: Frame[]) {
  const intervals = frames.slice(1).map((f, i) => f.at - frames[i].at);
  const span = frames.length ? frames[frames.length - 1].at - frames[0].at : 0;
  const q = quantiles(intervals);
  return {
    count: frames.length, hz: span ? intervals.length * 1000 / span : null,
    p50Ms: q(.5), p95Ms: q(.95), p99Ms: q(.99), maxGapMs: q(1),
    gapsOver200Ms: intervals.filter(ms => ms > windowMs).length,
    sameTimestampCount: intervals.filter(ms => ms === 0).length,
  };
}

function motionAxes(frames: Frame[]) {
  const groups = new Map<string, Frame[]>();
  for (const f of frames) {
    const group = groups.get(f.deviceId) ?? [];
    group.push(f);
    groups.set(f.deviceId, group);
  }
  return Array.from(groups, ([deviceId, rows]) => {
    const energy = (axis: "gx" | "gy" | "gz") => rows.reduce((sum, f) => sum + f[axis] ** 2, 0);
    const x = energy("gx"), y = energy("gy"), z = energy("gz");
    const total = x + y + z;
    const Ex = total ? x / total : null;
    const span = (axis: "roll" | "pitch" | "yaw") => {
      const q = quantiles(rows.map(f => f[axis]));
      return q(.95)! - q(.05)!;
    };
    const roll = span("roll"), pitch = span("pitch"), yaw = span("yaw");
    return {
      deviceId, sameTimestampCount: rows.length - new Set(rows.map(f => f.at)).size,
      Ex, Ey: total ? y / total : null, Ez: total ? z / total : null,
      roll, pitch, yaw,
      dominantAxis: !total ? null : x > Math.max(y,z) ? "Roll/X" : y > Math.max(x,z) ? "Pitch/Y"
        : z > Math.max(x,y) ? "Yaw/Z" : null,
      advice: Ex !== null && Ex >= .7 && roll > pitch
        ? "主运动轴为 Roll/X，非 Pitch。请将佩戴方向旋转 90°，使 Y/Pitch 对齐膝关节屈伸轴，重新归零后复测。" : null,
    };
  });
}

function rotation(f: Frame) {
  return new Quaternion().setFromEuler(new Euler(f.roll * rad, f.pitch * rad, f.yaw * rad, "ZYX"));
}

// Same mutual-nearest rule as buildSynchronizedPairs, without inventing clinical eligibility.
function synchronize(upper: Frame[], lower: Frame[]) {
  const pairs = [];
  let i = 0, j = 0;
  while (i < upper.length && j < lower.length) {
    const a = upper[i], b = lower[j];
    const gap = Math.abs(a.at - b.at);
    if (a.at < b.at && (gap > windowMs || (upper[i+1] && Math.abs(upper[i+1].at - b.at) < gap))) {
      i++;
      continue;
    }
    if (b.at < a.at && (gap > windowMs || (lower[j+1] && Math.abs(lower[j+1].at - a.at) < gap))) {
      j++;
      continue;
    }
    if (a.deviceId !== b.deviceId) {
      pairs.push({
        start: Math.min(a.at, b.at), end: Math.max(a.at, b.at), gap,
        pitch: b.pitch - a.pitch, relative: rotation(a).invert().multiply(rotation(b)),
      });
    }
    i++;
    j++;
  }
  return pairs;
}

function errors(values: number[]) {
  if (!values.length) return null;
  const abs = values.map(Math.abs);
  const q = quantiles(abs);
  const mean = (xs: number[]) => xs.reduce((sum, x) => sum + x, 0) / xs.length;
  return { count: values.length, biasDeg: mean(values), maeDeg: mean(abs), p95Deg: q(.95)!, maxDeg: q(1)! };
}

function verdict(ok: boolean | null) {
  return ok === null ? "不可判定" : ok ? "通过" : "告警";
}

export function analyzeEvidencePackage(pkg: unknown, referenceSegments: readonly ReferenceSegment[] = []) {
  const data = parseLocalEvidencePackage(pkg);
  const refs = references.parse(referenceSegments);
  const origin = Date.parse(data.session.startedAt);
  const frames = data.samples.map(s => ({ ...s, at: Date.parse(s.recordedAt) - origin }));
  const upper = frames.filter(f => f.placement === "THIGH");
  const lower = frames.filter(f => f.placement === "SHANK");
  const THIGH = stream(upper), SHANK = stream(lower);
  const pairs = synchronize(upper, lower);
  const total = Math.max(upper.length, lower.length);
  const n = pairs.length;
  const gaps = quantiles(pairs.map(p => p.gap));
  const angles = quantiles(pairs.map(p => Math.abs(p.pitch)));
  const deviations = pairs.map(p => {
    const change = pairs[0].relative.angleTo(p.relative) / rad;
    const pitchChange = Math.abs(p.pitch - pairs[0].pitch);
    // Suppress floating-point noise at the strict 6° and 15° boundaries.
    return Math.round(Math.abs(change - pitchChange) * 1e9) / 1e9;
  });
  const pose = n ? {
    over6Ratio: deviations.filter(d => d > 6).length / n,
    over15Count: deviations.filter(d => d > 15).length,
    maxDeg: Math.max(...deviations),
  } : null;

  let cursor = 0;
  const combined: number[] = [];
  const segments = refs.map(ref => {
    const values: number[] = [];
    while (cursor < n && pairs[cursor].start < ref.endMs) {
      const p = pairs[cursor++];
      if (p.start >= ref.startMs && p.end < ref.endMs) values.push(Math.abs(p.pitch) - ref.angleDeg);
    }
    combined.push(...values);
    return { ...ref, metrics: errors(values) };
  });
  const reference = errors(combined);
  const coverage = total ? n / total : null;
  // Offline screening choices only. No clinical or production thresholds are changed.
  const checks = {
    "大腿无超过 200 ms 的缺口": verdict(THIGH.hz === null ? null : !THIGH.gapsOver200Ms),
    "小腿无超过 200 ms 的缺口": verdict(SHANK.hz === null ? null : !SHANK.gapsOver200Ms),
    "配对覆盖率 ≥90%": verdict(coverage === null ? null : coverage >= .9),
    "偏轴筛查（>6° 占比 <10% 且无 >15°）": verdict(!pose || n < 2 ? null : pose.over6Ratio < .1 && !pose.over15Count),
    "五档参考均有配对": verdict(!reference ? null : targets.every(t => segments.some(s => s.angleDeg === t && s.metrics))),
    "参考绝对误差 P95 ≤3°": verdict(reference ? reference.p95Deg <= 3 : null),
  };
  return {
    imuDiagnostics: imuDiagnostics(data.samples), imuHealth: summarizeImuHealth(data.samples),
    motionAxes: motionAxes(frames),
    gatewayEvents: data.events.filter(e => ["ACCEL_ALL_ZERO", "GYRO_ZERO_POSE_MOTION",
      "POSE_GYRO_DIVERGENCE", "GYRO_NEAR_SATURATION"].includes(e.type)),
    summary: summarizeEvidencePackage(data), streams: { THIGH, SHANK },
    pairing: { count: n, coverage, p50Ms: gaps(.5), p95Ms: gaps(.95), maxMs: gaps(1) },
    romDeg: n ? angles(.95)! - angles(.05)! : null, pose, reference, segments, checks,
  };
}

function demo() {
  const iso = (ms: number) => new Date(Date.UTC(2026, 0, 1) + ms).toISOString();
  const samples: Sample[] = [];
  const refs: ReferenceSegment[] = [];
  let previous = 0;
  for (const [index, angleDeg] of targets.entries()) {
    const start = index * 3000;
    refs.push({ startMs: start + 1000, endMs: start + 3000, angleDeg });
    for (let t = 0; t < 3000; t += 50) {
      const phase = Math.min(t / 1000, 1) * Math.PI;
      const delta = angleDeg - previous;
      const flex = previous + delta * (1 - Math.cos(phase)) / 2;
      for (const placement of ["THIGH", "SHANK"] as const) {
        const shank = placement === "SHANK";
        if (shank && index === 2 && t >= 1500 && t < 1800) continue;
        const k = (start + t) / 50 + Number(shank);
        const at = start + t + (shank ? 12 : 4) + Math.round(4 * Math.sin(k * 1.7));
        const pitch = -40 + (shank ? flex : 0) + .35 * Math.sin(k * .7);
        samples.push({
          id: "demo-" + samples.length, placement, deviceId: "demo-" + placement, deviceName: "模拟 BT50",
          recordedAt: iso(at), pitch, roll: .3 * Math.sin(k), yaw: .2 * Math.cos(k),
          ax: -Math.sin(pitch * rad), ay: 0, az: Math.cos(pitch * rad),
          gx: 0, gy: shank ? delta * Math.PI / 2 * Math.sin(phase) : 0, gz: 0,
        });
      }
    }
    previous = angleDeg;
  }
  // v1 only accepts HARDWARE. This in-memory test fixture is never exported or uploaded.
  return analyzeEvidencePackage({
    schemaVersion: "tka-local-evidence/v1", exportedAt: iso(15000), samples, events: [],
    session: {
      id: "synthetic-demo", subjectId: "synthetic-demo", status: "COMPLETED", source: "HARDWARE",
      sensorModel: "WT9011DCL-BT50", appVersion: "synthetic-demo", startedAt: iso(0),
      endedAt: iso(15000), endReason: "模拟结束", sampleCount: samples.length, eventCount: 0,
    },
  }, refs);
}

function report(result: ReturnType<typeof analyzeEvidencePackage>) {
  const fmt = (v?: number | null, unit = "") => v == null ? "不可判定" : v.toFixed(2) + unit;
  const pct = (v?: number | null) => fmt(v == null ? null : v * 100, "%");
  const metrics = (m: ReturnType<typeof errors>) => m
    ? `${m.count} 对，Bias/MAE/P95/Max（°） ${[m.biasDeg,m.maeDeg,m.p95Deg,m.maxDeg].map(x => fmt(x)).join(" / ")}`
    : "不可判定";
  console.log("IMU 原始帧异常（按设备首次出现）", result.imuDiagnostics);
  console.log("网关 IMU 告警（含校准预检）", result.gatewayEvents);
  const { pairing: p, pose } = result;
  console.log("WT9011DCL-BT50 离线工程诊断（不用于临床判定）");
  for (const h of result.imuHealth) {
    console.log(`${h.placement} ${h.deviceId} 全零 ${h.accelAllZeroFrames}/${h.frameCount} 帧（${pct(h.accelAllZeroRatio)}），${h.accelAllZeroSegments} 段，段起点中位间隔 ${fmt(h.medianIntervalMs," ms")}，${h.periodicity ?? "未确认周期性"}，近饱和 ${h.nearSaturationFrames} 帧，背离 ${h.divergenceWindows} 窗口`);
  }
  for (const a of result.motionAxes) {
    console.log(`${a.deviceId} 同时间戳重复 ${a.sameTimestampCount} 帧，主轴 ${a.dominantAxis ?? "不可判定"}，Ex/Ey/Ez ${[a.Ex,a.Ey,a.Ez].map(pct).join(" / ")}，Roll/Pitch/Yaw P95−P05（°） ${[a.roll,a.pitch,a.yaw].map(v => fmt(v)).join(" / ")}`);
    if (a.advice) console.log(a.advice);
  }
  for (const [side, s] of Object.entries(result.streams)) {
    console.log(`${side}  ${s.count} 帧，${fmt(s.hz," Hz")}，间隔 P50/P95/P99（ms） ${fmt(s.p50Ms)}/${fmt(s.p95Ms)}/${fmt(s.p99Ms)}，最大缺口 ${fmt(s.maxGapMs," ms")}，>200 ms 共 ${s.gapsOver200Ms} 次`);
  }
  console.log(`200 ms 内配对 ${p.count} 对，覆盖率 ${pct(p.coverage)}，时差 P50/P95/Max（ms） ${fmt(p.p50Ms)}/${fmt(p.p95Ms)}/${fmt(p.maxMs)}`);
  console.log(`pitch 差 ROM（P95−P05） ${fmt(result.romDeg,"°")}，相对首对三维偏离 >6° ${pct(pose?.over6Ratio)}，>15° ${pose?.over15Count ?? "不可判定"} 次，最大 ${fmt(pose?.maxDeg,"°")}`);
  for (const s of result.segments) console.log(`参考 ${s.angleDeg}° [${s.startMs}, ${s.endMs}) ms`, metrics(s.metrics));
  console.log("量角器对照汇总", metrics(result.reference));
  for (const [name, status] of Object.entries(result.checks)) console.log(`[${status}] ${name}`);
}

if (require.main === module) {
  const usage = '用法：node --import tsx scripts/analyze-evidence-package.ts <证据包.json> [--ref 参考.json] 或 --demo\n参考格式（相对会话起点，左闭右开）：[{"startMs":0,"endMs":2000,"angleDeg":0}]';
  try {
    const { values, positionals } = parseArgs({ allowPositionals: true, options: {
      demo: { type: "boolean" }, ref: { type: "string" },
    } });
    const read = (path: string): unknown => JSON.parse(readFileSync(path, "utf8").replace(/^\uFEFF/, ""));
    if (values.demo && !positionals.length && values.ref === undefined) {
      console.log("【模拟数据，非实机】合成双路 20 Hz，含 BLE 回调抖动与短暂断帧");
      report(demo());
    } else if (!values.demo && positionals.length === 1) {
      report(analyzeEvidencePackage(read(positionals[0]), values.ref === undefined ? [] : references.parse(read(values.ref))));
    } else throw new Error();
  } catch (error) {
    console.error(error instanceof z.ZodError ? "校验失败，请检查字段或参考段范围：" + error.issues[0]?.path.join(".") : "请检查参数、文件路径及 JSON 格式。");
    console.error(usage);
    process.exitCode = 1;
  }
}

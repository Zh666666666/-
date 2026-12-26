import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { isLivePair, isTrustedRealtimeSample, REFRESH_MS } from "../src/lib/sensor-freshness";

function replay() {
  const dir = mkdtempSync(join(tmpdir(), "network-"));
  try {
    execFileSync("javac", ["-d", dir, "scripts/NetworkReplay.java",
      "mobile-gateway-android/app/src/main/java/cn/tkarehab/gateway/UploadBatch.java",
      "mobile-gateway-android/app/src/main/java/cn/tkarehab/gateway/PreviewWindow.java"]);
    return execFileSync("java", ["-cp", dir, "cn.tkarehab.gateway.NetworkReplay"], { encoding: "utf8" });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function frame(t: number, side: number, received = t) {
  return { source: "HARDWARE" as const, gatewaySampleId: t + "-" + side, ingestIntegrity: "MATCHED" as const,
    recordedAt: new Date(t).toISOString(), receivedAt: new Date(received).toISOString(),
    placement: side ? "SHANK" as const : "THIGH" as const, patientId: "synthetic",
    deviceId: "sim-" + side, sessionId: "test", placementRevision: 1 };
}
const a = frame(1000, 0), b = frame(1000, 1);
assert.ok(isLivePair(a, b, 3000));
assert.ok(!isLivePair(a, b, 3001));
assert.ok(!isTrustedRealtimeSample(a, 999));
assert.ok(!isTrustedRealtimeSample(frame(1000, 1, 900), 1100));
assert.ok(!isTrustedRealtimeSample(frame(1000, 1, 5000), 1100));
assert.ok(!isTrustedRealtimeSample({ ...a, ingestIntegrity: "UNVERIFIED" }, 1100));
for (const invalid of [frame(1201, 1), { ...b, patientId: "other" }, { ...b, sessionId: "other" },
  { ...b, deviceId: a.deviceId }, { ...b, placementRevision: 2 }]) {
  assert.ok(!isLivePair(a, invalid, 1500));
}

const events: number[][] = [];
const report = [];
for (const line of replay().trim().split(/\r?\n/)) {
  const [name, kind, ...args] = line.split(" ");
  if (kind !== "end") {
    events.push([Number(kind), ...args.map(Number)]);
    continue;
  }
  const [stored, repeats, rejected, peak, drainMs] = args.map(Number);
  const server = [-1, -1], received = [-1, -1];
  let shown: ReturnType<typeof frame>[] = [];
  let cursor = 0, scheduled = Infinity, response = Infinity, recovered = Infinity;
  let reads: typeof shown = [];
  const ages: number[] = [];
  let stale = 0;
  const offline = name === "offline" || name === "dualOffline";
  const reconnects = [30000, 90000, 150000];
  const recoveryMs: number[] = [];
  const duration = name === "dualFlapping" ? 180000 : offline ? 120000 : name === "dualFull" ? 800000 :
    ["overflow", "dualLong"].includes(name) ? 540000 : 60000;
  // SSE schedules a snapshot; model 50 ms for the read, with a 1 s polling fallback.
  for (let t = 0; t < duration; t++) {
    while (cursor < events.length && events[cursor][0] === t) {
      const event = events[cursor++];
      for (let side = 0; side < 2; side++) {
        if (event[side + 1] > server[side]) {
          server[side] = event[side + 1];
          received[side] = t;
        }
      }
      scheduled = Math.min(scheduled, t + REFRESH_MS);
    }
    if (t === response) {
      shown = reads;
      response = Infinity;
    }
    if (scheduled === t || t % 1000 === 0) {
      if (scheduled === t) scheduled = Infinity;
      if (response === Infinity && server.every(s => s >= 0)) {
        reads = server.map((s, i) => frame(s, i, received[i]));
        response = t + 50;
      }
    }
    if (t % 50 || t < 2000) continue;
    const live = isLivePair(shown[0], shown[1], t);
    if (name === "dualFlapping") {
      const phase = t % 60000;
      if (phase >= 12500 && phase < 30000) assert.equal(live, false);
      const start = reconnects[recoveryMs.length];
      if (live && t >= start) recoveryMs.push(t - start);
    }
    if (offline) {
      if (t >= 12500 && t < 70000) assert.equal(live, false);
      if (t >= 70000 && live) recovered = Math.min(recovered, t - 70000);
    }
    if ((name === "single" || name === "dualSingle") && t >= 32000) {
      assert.ok(!live && isTrustedRealtimeSample(shown[0], t));
    }
    if (!live) stale++;
    if (shown.length) ages.push(t - Math.min(...shown.map(s => Date.parse(s.recordedAt))));
  }
  ages.sort((a, b) => a - b);
  const p95 = ages[Math.floor(ages.length * 0.95)] ?? null;
  if (["normal", "fast", "lostAck"].includes(name)) assert.equal(stale, 0);
  if (offline) assert.ok(recovered <= 2000 && drainMs > recovered && drainMs < 30000);
  if (name === "lostAck") assert.ok(repeats > 0 && stored === 2400);
  if (name === "slow") assert.ok(stale > 0 && peak > 1000);
  if (name === "dualSlow") assert.ok(p95 <= 2000 && stale === 0 && stored === 6000 && repeats > 0);
  if (name === "dualFixed") assert.ok(p95 > 2000 && stale > 0);
  if (name === "dualLong") assert.ok(stored === 54000 && peak > 50000);
  if (name === "dualSingle") assert.equal(stored, 1800);
  if (name === "dualFlapping") {
    assert.equal(stored, 18000);
    assert.equal(recoveryMs.length, 3);
    recovered = Math.max(...recoveryMs);
    assert.ok(recovered <= 2000);
    assert.ok(peak < 3000);
  }
  if (name === "dualFull") assert.ok(rejected > 0 && peak === 75000);
  else if (name === "overflow") assert.ok(rejected > 0 && peak === 50000);
  else assert.equal(rejected, 0);
  report.push({ name, stored, repeats, rejected, peak, drainMs, recovered: Number.isFinite(recovered) ? recovered : null,
    p95, unavailablePct: +(100 * stale / (duration - 2000) * 50).toFixed(2) });
  events.length = 0;
}
assert.equal(report.length, 14);
console.table(report);

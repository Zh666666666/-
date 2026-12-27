import assert from "node:assert/strict";
import test from "node:test";
import { epoch, motion, calibration } from "../../../../../scripts/synthetic-motion";
import { gatewayCanAccess } from "@/lib/request-security";
import { configureTestEnvironment } from "../../patient-access/test-support";

configureTestEnvironment();
process.env.APP_MODE = "demo";
process.env.OPENROUTER_API_KEY = process.env.AI_RESPONSES_API_KEY = "";
const grant = { patientId: "sim", deviceSerials: ["sim-T", "sim-S"], expiresAt: new Date(Date.now() + 60000), revokedAt: null };
Object.assign(globalThis, { prisma: { gatewayCredential: { findUnique: async () => grant } } });

const samples = motion(10).map(s => ({ ...s, deviceName: "synthetic" }));
samples[5].gx = 1997;
const exportedAt = new Date(epoch + 12010).toISOString();
const evidencePackage = {
  schemaVersion: "tka-local-evidence/v1", exportedAt, samples, events: [],
  session: {
    id: "sim-session", subjectId: "sim", status: "COMPLETED", source: "HARDWARE", sensorModel: "WT9011DCL-BT50",
    appVersion: "synthetic", startedAt: new Date(epoch).toISOString(), endedAt: exportedAt, endReason: "test",
    sampleCount: samples.length, eventCount: 0,
  },
};
const request = (body: unknown, headers: Record<string, string> = { cookie: "tka-role=family" }) =>
  new Request("http://localhost/api/evidence/diagnose", { method: "POST", headers, body: JSON.stringify(body) });

test("diagnosis requires login, validates v1, parameters, declared and actual body size", async () => {
  const { POST } = await import("./route");
  assert.equal(gatewayCanAccess("/api/evidence/diagnose", "POST"), true);
  assert.equal(gatewayCanAccess("/api/evidence/diagnose", "GET"), false);
  assert.equal((await POST(request({}, {}))).status, 401);
  assert.equal((await POST(request({}, { authorization: "Bearer invalid" }))).status, 401);
  assert.equal((await POST(request({ evidencePackage: {} }))).status, 400);
  assert.equal((await POST(request({ evidencePackage, targetFlexion: 999 }))).status, 400);
  assert.equal((await POST(request({}, { cookie: "tka-role=nurse", "content-length": "5242881" }))).status, 413);
  assert.equal((await POST(request("测".repeat(1800000)))).status, 413);
});

test("reconstructs synthetic v2 measurements without granting calibration or returning raw rows", async () => {
  const { POST } = await import("./route");
  const response = await POST(request({ evidencePackage, targetFlexion: 115, surgicalSide: "LEFT",
    softwareZeroOffsets: { THIGH: { roll: 0, pitch: 0 }, SHANK: { roll: 0, pitch: 0 } } }));
  assert.equal(response.status, 200);
  const data = await response.json();
  assert.equal(data.devices.length, 2);
  assert.equal(data.devices[1].axes.dominantAxis, "Pitch/Y");
  assert.equal(data.devices[1].health.nearSaturationFrames, 1);
  assert.ok(!("rows" in data.devices[0]));
  assert.equal(data.metrics.training.repetitions, 3);
  assert.ok(data.cleanGravityTiltRomDeg > 100);
  assert.ok(Math.abs(data.metrics.rom.value - data.cleanGravityTiltRomDeg) < 0.1);
  assert.equal(data.qualityGate.passed, false);
  assert.equal(data.qualityGate.calibrationStatus, "MISSING");
  assert.equal(data.analysis.provider, "local:clinical-evidence-v1");
  assert.match(data.analysis.report, /115°/);
  assert.match(data.analysis.recommendation, /坏帧/);
});

test("slip cuts the replay and only de-identified pre-impact samples reach the provider", async t => {
  const { POST } = await import("./route");
  const detached = samples.map(frame => {
    const time = Date.parse(frame.recordedAt) - epoch;
    if (frame.placement === "THIGH" || time < 4800) return frame;
    return { ...frame, roll: 100, az: time === 4903 ? 0.2 : time === 5003 ? 4 : 1, gx: time === 5003 ? 600 : 0 };
  });
  const capture: string[] = [];
  t.mock.method(globalThis, "fetch", async (_url: string, init: RequestInit) => {
    capture.push(JSON.parse(String(init.body)).messages[1].content);
    return Response.json({ choices: [{ message: { content: JSON.stringify({ report: "技术复核", recommendation: "复测" }) } }] });
  });
  process.env.OPENROUTER_API_KEY = "test";
  try {
    const response = await POST(request({ evidencePackage: { ...evidencePackage, samples: detached } }));
    const data = await response.json();
    assert.equal(data.slipEvents[0].placement, "SHANK");
    assert.equal(data.metrics.training.repetitions, 1);
    assert.equal(capture.length, 1);
    assert.doesNotMatch(capture[0], /sim-session|sim-T|sim-S|synthetic|2026-01-01|subjectId|deviceId|recordedAt/);
    const { rawEvidence } = JSON.parse(capture[0]);
    assert.ok(rawEvidence.length > 0);
    const cutoff = Date.parse(data.slipEvents[0].recordedAt) - epoch - 300;
    assert.ok(rawEvidence.every((row: { offsetSeconds: number; gx: number }) =>
      row.offsetSeconds * 1000 <= cutoff && row.gx !== 1997));
  } finally {
    process.env.OPENROUTER_API_KEY = "";
  }
});

test("gateway authorization checks patient and device scope", async () => {
  const { POST } = await import("./route");
  process.env.APP_MODE = "production";
  const headers = { authorization: "Bearer tka_gw_" + "a".repeat(43) };
  try {
    assert.equal((await POST(request({ evidencePackage }, headers))).status, 200);
    const session = { ...evidencePackage.session, subjectId: "other" };
    assert.equal((await POST(request({ evidencePackage: { ...evidencePackage, session } }, headers))).status, 403);
    const changed = samples.map(s => ({ ...s, deviceId: "other" }));
    assert.equal((await POST(request({ evidencePackage: { ...evidencePackage, samples: changed } }, headers))).status, 403);
  } finally {
    process.env.APP_MODE = "demo";
  }
});

test("demo analysis gates sessions and stores eligible synthetic fixtures", async () => {
  const { POST } = await import("../../ai-analyses/route");
  const store = await import("@/lib/demo-store");
  const patientId = store.getDemoDashboardData().patients[0].id;
  const analyze = () => POST(request({ patientId }, { authorization: "Bearer demo" }));
  assert.equal((await analyze()).status, 404);
  const sessionId = store.addDemoSensorSession({ patientId }).id;
  assert.equal((await analyze()).status, 409);
  store.addDemoCalibrationRecord({ patientId, sessionId, ...calibration, placementRevision: 1 });
  for (const frame of motion(10)) {
    store.addDemoSensorSample({ ...frame, patientId, sessionId, raw: { kneeAngleMode: "DUAL_SENSOR" } });
  }
  store.finishDemoSensorSession(sessionId);
  const response = await analyze();
  assert.equal(response.status, 200);
  const result = await response.json();
  assert.equal(result.sessionId, sessionId);
  assert.equal(result.provider, "local:clinical-evidence-v1");
  assert.equal(store.getDemoDashboardData().aiAnalyses[0].id, result.id);
});

import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { performance } from "node:perf_hooks";
import { configureTestEnvironment } from "../../patient-access/test-support";

// Only the disposable CI database is allowed, never the normal application URL.
const databaseUrl = process.env.PATIENT_TEST_DATABASE_URL;
if (databaseUrl) {
  const url = new URL(databaseUrl);
  assert.ok(["postgres:", "postgresql:"].includes(url.protocol));
  assert.ok(["127.0.0.1", "localhost", "[::1]"].includes(url.hostname));
  assert.match(url.pathname, /^\/tka_patient_test(?:_[a-zA-Z0-9]+)?$/);
  assert.equal(url.search, "");
  configureTestEnvironment(databaseUrl);
}

test("concurrent synthetic dual-device batches preserve receipts, ownership and replay counts", {
  skip: !databaseUrl && "Requires a migrated disposable PATIENT_TEST_DATABASE_URL",
  timeout: 120_000,
}, async (t) => {
  const { prisma } = await import("@/lib/prisma");
  const { newGatewayToken, hashGatewayToken } = await import("@/lib/gateway-auth");
  const { POST } = await import("./route");
  const prefix = `capacity-${randomUUID()}`;
  const patientIds: string[] = [];
  const deviceIds: string[] = [];
  const durations: number[] = [];
  const request = (token: string, samples: unknown[]) => new Request("http://localhost/api/sensor-samples/batch", {
    method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
    body: JSON.stringify({ samples }),
  });
  try {
    const fixtures: Array<{
      patient: { id: string }; session: { id: string }; token: string;
      samples: Array<{
        deviceId: string; gatewaySampleId: string; patientId: string; sessionId: string;
        captureSequence: number; roll: number; recordedAt: string;
        raw: { syntheticCapacityTest: boolean; kneeAngleMode: string };
      }>;
    }> = [];
    for (let index = 0; index < 4; index += 1) {
      const patient = await prisma.patient.create({ data: {
        medicalRecordNo: `${prefix}-${index}`, name: "Synthetic capacity fixture", age: 60,
        surgeryDate: new Date("2026-01-01"),
      } });
      patientIds.push(patient.id);
      const devices: Array<{ id: string; serialNo: string }> = [];
      for (const placement of ["THIGH", "SHANK"] as const) {
        const device = await prisma.device.create({ data: {
          serialNo: `${prefix}-${index}-${placement}`, name: "Synthetic sensor", ownerPatientId: patient.id,
        } });
        deviceIds.push(device.id);
        await prisma.deviceBinding.create({ data: { patientId: patient.id, deviceId: device.id, placement } });
        devices.push(device);
      }
      const session = await prisma.sensorSession.create({ data: { patientId: patient.id } });
      const token = newGatewayToken();
      await prisma.gatewayCredential.create({ data: {
        tokenHash: hashGatewayToken(token), patientId: patient.id, deviceSerials: devices.map((d) => d.serialNo),
        label: "Synthetic capacity test", createdBy: prefix, expiresAt: new Date(Date.now() + 60_000),
      } });
      const samples = Array.from({ length: 80 }, (_, n) => ({
        patientId: patient.id, sessionId: session.id, deviceId: devices[n % 2].id,
        gatewaySampleId: `${prefix}-${index}-${n}`, captureSequence: Math.floor(n / 2),
        placement: n % 2 === 0 ? "THIGH" : "SHANK", placementRevision: 0,
        recordedAt: new Date(Date.now() - 60_000 + Math.floor(n / 2) * 20).toISOString(),
        roll: n / 10, pitch: 10, yaw: 0, ax: 0, ay: 0, az: 1, gx: 0, gy: 0, gz: 0,
        confidence: 0.35, raw: { syntheticCapacityTest: true, kneeAngleMode: "SINGLE_SENSOR_PROVISIONAL" },
      }));
      fixtures.push({ patient, session, token, samples });
    }
    const started = performance.now();
    // Concurrent clients, each replaying exactly the same IDs while other clients upload.
    await Promise.all(fixtures.map(async ({ token, samples }) => {
      // The preview may insert the newest pair before the archive replays its full batch.
      const preview = await (await POST(request(token, samples.slice(-2)))).json();
      assert.equal(preview.accepted, 2);
      for (let attempt = 0; attempt < 2; attempt += 1) {
        const before = performance.now();
        const response = await POST(request(token, samples));
        durations.push(performance.now() - before);
        assert.equal(response.status, 200);
        const body = await response.json();
        assert.equal(body.accepted, samples.length);
        assert.equal(body.results.length, samples.length);
        for (let n = 0; n < samples.length; n += 1) {
          const result = body.results[n];
          assert.ok(result.status >= 200 && result.status < 300);
          assert.equal(result.body.duplicate, attempt === 1 || n >= samples.length - 2);
          assert.equal(result.body.receipt.gatewaySampleId, samples[n].gatewaySampleId);
          assert.equal(result.body.receipt.captureSequence, samples[n].captureSequence);
          assert.equal(result.body.receipt.values.roll, samples[n].roll);
          assert.equal(result.body.sample.patientId, samples[n].patientId);
        }
      }
    }));
    const elapsedMs = performance.now() - started;
    for (const fixture of fixtures) {
      for (const last of fixture.samples.slice(-2)) {
        const device = await prisma.device.findUniqueOrThrow({ where: { id: last.deviceId } });
        assert.equal(device.lastSeenAt?.toISOString(), last.recordedAt);
      }
      assert.equal(await prisma.sensorSample.count({ where: { patientId: fixture.patient.id } }), 80);
      assert.equal((await prisma.sensorSession.findUniqueOrThrow({ where: { id: fixture.session.id } })).sampleCount, 80);
      const denied = await (await POST(request(fixtures[(fixtures.indexOf(fixture) + 1) % fixtures.length].token, [fixture.samples[0]]))).json();
      assert.equal(denied.accepted, 0);
      assert.equal(denied.results[0].status, 403);
      const conflict = await (await POST(request(fixture.token, [{ ...fixture.samples[0], roll: 99 }]))).json();
      assert.equal(conflict.results[0].status, 409);
    }
    assert.equal(await prisma.kneeDataRecord.count({ where: { patientId: { in: patientIds } } }), 0);
    assert.equal(await prisma.alertLog.count({ where: { patientId: { in: patientIds } } }), 0);
    const { PATCH } = await import("../../sensor-sessions/[id]/route");
    const ai = t.mock.method(globalThis, "fetch", async () => Response.json({}));
    for (const [index, peak] of [110, 60, 60].entries()) {
      const inconsistent = index === 2;
      const zero = { roll: 0, pitch: 0, yaw: 0 };
      const side = { offset: zero, zeroGeneration: "legacy" };
      const angleVersion = "pitch-difference-v1";
      const { patient, token, samples } = fixtures[index];
      const session = await prisma.sensorSession.create({ data: { patientId: patient.id } });
      const conflicts = await (await POST(request(token, [
        { ...samples[0], sessionId: session.id },
        { ...samples[0], raw: { ...samples[0].raw, angleVersion: "pitch-difference-v1", zeroGeneration: "raw" } },
      ]))).json();
      assert.deepEqual(conflicts.results.map((r: { status: number }) => r.status), [409, 409]);
      assert.equal(await prisma.sensorSample.count({ where: { sessionId: session.id } }), 0);
      await prisma.calibrationRecord.create({ data: {
        patientId: patient.id, sessionId: session.id, quality: "GOOD",
        baseline: { angleVersion, thigh: side, shank: side },
        thighDeviceId: samples[0].deviceId, shankDeviceId: samples[1].deviceId,
      } });
      const start = Date.now() - 8000;
      // A newer calibration from a different session must not invalidate this one.
      await prisma.calibrationRecord.create({ data: {
        patientId: patient.id, sessionId: samples[0].sessionId, quality: "POOR",
        thighDeviceId: samples[0].deviceId, shankDeviceId: samples[1].deviceId,
      } });
      const motion = samples.map((s, i) => {
        const phase = Math.floor(i / 2) * Math.PI / 10;
        const angle = peak * (1 - Math.cos(phase)) / 2;
        const movingShank = !inconsistent && i % 2 === 1;
        return {
          ...s, gatewaySampleId: s.gatewaySampleId + "-cycle", sessionId: session.id,
          recordedAt: new Date(start + Math.floor(i / 2) * 200 + i % 2).toISOString(),
          confidence: 0.95, flexionAngle: angle,
          roll: 0, pitch: movingShank ? angle : 0,
          gy: movingShank ? (peak * Math.PI / 4) * Math.sin(phase) : 0,
          raw: { syntheticCapacityTest: true, kneeAngleMode: "DUAL_SENSOR", angleVersion, zeroGeneration: "legacy", softwareZero: zero },
        };
      });
      assert.equal((await (await POST(request(token, motion))).json()).accepted, 80);
      assert.equal(await prisma.kneeDataRecord.count({ where: { patientId: patient.id } }), 0);
      const alerts = () => prisma.alertLog.count({ where: { patientId: patient.id, type: "ROM_LOW" } });
      assert.equal(await alerts(), 0);
      const finish = () => PATCH(new Request("http://localhost/api/sensor-sessions/" + session.id, {
        method: "PATCH", headers: { authorization: `Bearer ${token}` }, body: JSON.stringify({ status: "COMPLETED" }),
      }), { params: Promise.resolve({ id: session.id }) });
      const result = await (await finish()).json();
      assert.equal(result.summary.metrics.training.repetitions, inconsistent ? null : 2);
      assert.equal(result.summary.metrics.clinicalEligible, !inconsistent);
      assert.equal(result.summary.historyPoint?.activityFrequency ?? null, inconsistent ? null : 2);
      const late = await (await POST(request(token, [{ ...motion[0], gatewaySampleId: motion[0].gatewaySampleId + "-late" }]))).json();
      assert.equal(late.results[0].status, 409);
      assert.equal(await prisma.sensorSample.count({ where: { sessionId: session.id } }), 80);
      if (inconsistent) {
        assert.ok(result.summary.metrics.dataQuality.reasonCodes.includes("POSE_DISAGREEMENT"));
        assert.equal(result.summary.metrics.risk.score, null);
      }
      assert.deepEqual(await (await finish()).json(), result);
      assert.equal(await alerts(), peak === 60 && !inconsistent ? 1 : 0);
    }
    assert.equal(ai.mock.callCount(), 2);
    ai.mock.restore();
    durations.sort((a, b) => a - b);
    t.diagnostic(JSON.stringify({ scope: "in-process route + real PostgreSQL, no HTTP/BLE/browser",
      patients: 4, uniqueSamples: 320, replayedSamples: 328, elapsedMs: Math.round(elapsedMs),
      uniqueSamplesPerSecond: Math.round(320_000 / elapsedMs),
      batchP50Ms: Math.round(durations[Math.ceil(durations.length * 0.5) - 1]),
      batchP95Ms: Math.round(durations[Math.ceil(durations.length * 0.95) - 1]) }));
  } finally {
    await prisma.patient.deleteMany({ where: { id: { in: patientIds } } });
    await prisma.device.deleteMany({ where: { id: { in: deviceIds } } });
    await prisma.$disconnect();
  }
});

import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { z } from "zod";

import { addDemoSensorSample, getDemoAnalysisSession, getDemoSensorLiveSnapshot } from "@/lib/demo-store";
import { ensureDemoPatients } from "@/lib/data";
import { runtimeUnavailableResponse } from "@/lib/api-runtime";
import { gatewayUnauthorizedResponse, gatewayDeviceUnauthorizedResponse } from "@/lib/gateway-auth";
import { isDemoMode } from "@/lib/env";
import { prisma } from "@/lib/prisma";
import { measurementIssue, measurementVersion } from "@/lib/measurement-version";
import { calculateLiveWindow, liveSamplesPerSide } from "@/lib/rehab-metrics";
import { isJsonWithinBytes } from "@/lib/request-limits";
import { isLivePair } from "@/lib/sensor-freshness";
import { serializeKneeRecord, type SensorSampleItem } from "@/lib/rehab";
import { resolveSensorDataSource, sensorDataSources } from "@/lib/sample-provenance";
import { publishSensorLiveEvent } from "@/lib/sensor-live-broker";
import { requestCanAccessPatient } from "@/lib/server-access";
import {
  buildIngestRaw,
  buildUploadReceipt,
  readSampleProvenance,
  sampleMatchesPayload,
} from "@/lib/sensor-receipt";
import {
  clinicalRecordIntervalMs,
  isClinicalKneeAngle,
  healthyPairWindow,
  resolveTrustedClinicalPairAngle,
} from "@/lib/sensor-ingestion";

const sensorSampleSchema = z.object({
  gatewaySampleId: z.string().min(8).max(128).optional(),
  captureSequence: z.coerce.number().int().nonnegative().optional(),
  sessionId: z.string().max(128).optional().nullable(),
  deviceId: z.string().max(128).optional().nullable(),
  patientId: z.string().min(1).max(128),
  source: z.enum(sensorDataSources).optional(),
  placement: z.enum(["THIGH", "SHANK", "BRACE", "UNKNOWN"]).optional().default("UNKNOWN"),
  placementRevision: z.coerce.number().int().nonnegative().optional().default(0),
  recordedAt: z.string().datetime().optional(),
  roll: z.coerce.number().optional().nullable(),
  pitch: z.coerce.number().optional().nullable(),
  yaw: z.coerce.number().optional().nullable(),
  q0: z.coerce.number().optional().nullable(),
  q1: z.coerce.number().optional().nullable(),
  q2: z.coerce.number().optional().nullable(),
  q3: z.coerce.number().optional().nullable(),
  ax: z.coerce.number().optional().nullable(),
  ay: z.coerce.number().optional().nullable(),
  az: z.coerce.number().optional().nullable(),
  gx: z.coerce.number().optional().nullable(),
  gy: z.coerce.number().optional().nullable(),
  gz: z.coerce.number().optional().nullable(),
  flexionAngle: z.coerce.number().min(0).max(150).optional().nullable(),
  extensionAngle: z.coerce.number().min(-20).max(40).optional().nullable(),
  confidence: z.coerce.number().min(0).max(1).optional().nullable(),
  batteryLevel: z.coerce.number().int().min(0).max(100).optional().nullable(),
  signalStrength: z.coerce.number().int().min(0).max(100).optional().nullable(),
  raw: z.unknown().refine((value) => isJsonWithinBytes(value), "raw metadata is too large").optional(),
});

function resolveKneeAngleMode(raw: unknown, confidence: number | null | undefined): SensorSampleItem["kneeAngleMode"] {
  if (raw && typeof raw === "object" && "kneeAngleMode" in raw) {
    const mode = (raw as { kneeAngleMode?: unknown }).kneeAngleMode;
    if (mode === "DUAL_SENSOR" || mode === "SINGLE_SENSOR_PROVISIONAL" || mode === "UNKNOWN") {
      return mode;
    }
  }

  if (typeof confidence === "number") {
    return isClinicalKneeAngle(confidence) ? "DUAL_SENSOR" : "SINGLE_SENSOR_PROVISIONAL";
  }

  return null;
}

function serializeSensorSample(sample: {
  id: string;
  gatewaySampleId: string | null;
  patientId: string;
  deviceId: string | null;
  sessionId: string | null;
  placement: SensorSampleItem["placement"];
  placementRevision: number;
  source: SensorSampleItem["source"];
  recordedAt: Date;
  createdAt: Date;
  roll: number | null;
  pitch: number | null;
  yaw: number | null;
  ax: number | null;
  ay: number | null;
  az: number | null;
  gx: number | null;
  gy: number | null;
  gz: number | null;
  flexionAngle: number | null;
  extensionAngle: number | null;
  confidence: number | null;
  raw: unknown;
}): SensorSampleItem {
  const provenance = readSampleProvenance(sample);
  return {
    id: sample.id,
    ...provenance,
    patientId: sample.patientId,
    deviceId: sample.deviceId,
    sessionId: sample.sessionId,
    placement: sample.placement,
    placementRevision: sample.placementRevision,
    source: sample.source,
    recordedAt: sample.recordedAt.toISOString(),
    roll: sample.roll,
    pitch: sample.pitch,
    yaw: sample.yaw,
    ax: sample.ax,
    ay: sample.ay,
    az: sample.az,
    gx: sample.gx,
    gy: sample.gy,
    gz: sample.gz,
    flexionAngle: sample.flexionAngle,
    extensionAngle: sample.extensionAngle,
    confidence: sample.confidence,
    batteryLevel: null,
    signalStrength: null,
    kneeAngleMode: resolveKneeAngleMode(sample.raw, sample.confidence),
    clinicalEligible: isClinicalKneeAngle(sample.confidence),
  };
}

function demoSampleMatchesPayload(sample: SensorSampleItem, body: z.infer<typeof sensorSampleSchema>) {
  const version = measurementVersion(body.raw);
  const numericKeys = ["roll", "pitch", "yaw", "ax", "ay", "az", "gx", "gy", "gz"] as const;
  return sample.gatewaySampleId === (body.gatewaySampleId ?? null)
    && sample.angleVersion === version.angleVersion && sample.zeroKey === version.zeroKey
    && sample.patientId === body.patientId && sample.sessionId === (body.sessionId ?? null)
    && sample.deviceId === (body.deviceId ?? null) && sample.placementRevision === body.placementRevision
    && sample.flexionAngle === (body.flexionAngle ?? null) && sample.confidence === (body.confidence ?? null)
    && sample.extensionAngle === (body.extensionAngle ?? null)
    && sample.kneeAngleMode === resolveKneeAngleMode(body.raw, body.confidence)
    && sample.captureSequence === (body.captureSequence ?? null)
    && sample.placement === body.placement
    && sample.recordedAt === (body.recordedAt ?? sample.recordedAt)
    && numericKeys.every((key) => sample[key] === (body[key] ?? null));
}

function publishFrame(sample: SensorSampleItem) {
  if (!sample.receivedAt) return;
  const frame = { ...sample, receivedAt: sample.receivedAt };
  delete frame.protocol;
  delete frame.transport;
  // Keep zeroKey to detect a re-zero between snapshots.
  delete frame.angleVersion;
  publishSensorLiveEvent({
    patientId: sample.patientId,
    gatewaySampleId: sample.gatewaySampleId ?? null,
    placement: sample.placement,
    receivedAt: sample.receivedAt,
    sample: frame,
  });
}

const angle = z.number().finite().min(-180).max(180);
const sensorZero = z.object({
  offset: z.object({ roll: angle, pitch: angle, yaw: angle }),
  zeroGeneration: z.string().regex(/^(legacy|[a-f0-9-]{36})$/),
});
const baselineSchema = z.object({ thigh: z.unknown().optional(), shank: z.unknown().optional() });

function displayBaseline(
  session: { id: string; status: string; placementRevision: number } | null,
  calibration: {
    sessionId: string | null; placementRevision?: number; quality: string; baseline?: unknown;
    thighDeviceId: string | null; shankDeviceId: string | null;
  } | null | undefined,
  thigh?: SensorSampleItem | null,
  shank?: SensorSampleItem | null,
) {
  if (session?.status !== "ACTIVE" || calibration?.quality !== "GOOD"
    || calibration.sessionId !== session.id || calibration.placementRevision !== session.placementRevision) return null;
  const baseline = baselineSchema.safeParse(calibration.baseline);
  if (!baseline.success) return null;
  function matchingZero(value: unknown, deviceId: string | null, frame?: SensorSampleItem | null) {
    if (!deviceId || frame?.source !== "HARDWARE" || frame.deviceId !== deviceId) return null;
    const parsed = sensorZero.safeParse(value);
    if (!parsed.success) return null;
    const { zeroGeneration, offset } = parsed.data;
    if (frame.zeroKey && frame.zeroKey !== measurementVersion({ zeroGeneration, softwareZero: offset }).zeroKey) return null;
    return parsed.data;
  }
  const result = {
    thigh: matchingZero(baseline.data.thigh, calibration.thighDeviceId, thigh),
    shank: matchingZero(baseline.data.shank, calibration.shankDeviceId, shank),
  };
  return result.thigh || result.shank ? result : null;
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const patientId = url.searchParams.get("patientId");
  const limit = Number(url.searchParams.get("limit") ?? "40");
  const safeLimit = Number.isFinite(limit) ? Math.max(1, Math.min(Math.trunc(limit), 200)) : 40;

  if (!patientId) {
    return NextResponse.json({ error: "patientId is required" }, { status: 400 });
  }

  const unavailable = runtimeUnavailableResponse();
  if (unavailable) return unavailable;

  if (isDemoMode()) {
    const analysis = getDemoAnalysisSession(patientId);
    const current = analysis?.session;
    const session = current ? { id: current.id, status: current.status, placementRevision: current.placementRevision } : null;
    const calibrationBaseline = displayBaseline(session, analysis?.calibration,
      analysis?.serializedSamples.findLast(frame => frame.placement === "THIGH"),
      analysis?.serializedSamples.findLast(frame => frame.placement === "SHANK"));
    if (url.searchParams.has("liveScope")) {
      return NextResponse.json({ patientId, session, calibrationBaseline, serverTime: Date.now() });
    }
    if (url.searchParams.has("liveAttitude")) {
      const snap = getDemoSensorLiveSnapshot(patientId);
      return NextResponse.json({
        patientId,
        session,
        calibrationBaseline,
        serverTime: Date.now(),
        latestByPlacement: {
          THIGH: snap.latestByPlacement.THIGH ?? null,
          SHANK: snap.latestByPlacement.SHANK ?? null,
        },
      });
    }
    const snapshot = getDemoSensorLiveSnapshot(patientId);
    return NextResponse.json({ ...snapshot, patientId, session, calibrationBaseline, serverTime: Date.now() });
  }

  if (!await requestCanAccessPatient(request, patientId)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const session = await prisma.sensorSession.findFirst({
    where: { patientId, source: "HARDWARE" },
    orderBy: { startedAt: "desc" },
    select: { id: true, status: true, placementRevision: true, startedAt: true, endedAt: true, sampleCount: true },
  });
  const calibrationQuery = prisma.calibrationRecord.findFirst({
    where: { patientId, placementRevision: session?.placementRevision ?? 0, sessionId: session?.id ?? null },
    orderBy: { createdAt: "desc" },
    select: { sessionId: true, quality: true, thighDeviceId: true, shankDeviceId: true, placementRevision: true, baseline: true },
  });
  if (url.searchParams.has("liveScope") || url.searchParams.has("liveAttitude")) {
    const latestFrame = (placement: "THIGH" | "SHANK") => session?.status === "ACTIVE"
      ? prisma.sensorSample.findFirst({
          where: { patientId, sessionId: session.id, placementRevision: session.placementRevision, placement, source: "HARDWARE" },
          orderBy: [{ recordedAt: "desc" }, { createdAt: "desc" }],
        })
      : null;
    const [calibration, thigh, shank] = await Promise.all([calibrationQuery, latestFrame("THIGH"), latestFrame("SHANK")]);
    const THIGH = thigh ? serializeSensorSample(thigh) : null;
    const SHANK = shank ? serializeSensorSample(shank) : null;
    const calibrationBaseline = displayBaseline(session, calibration, THIGH, SHANK);
    const scope = { patientId, session, calibrationBaseline, serverTime: Date.now() };
    return NextResponse.json(url.searchParams.has("liveScope") ? scope : { ...scope, latestByPlacement: { THIGH, SHANK } });
  }
  const sampleWhere = session ? {
    patientId,
    sessionId: session.id,
    placementRevision: session.placementRevision,
  } : { patientId, sessionId: null };
  const [samples, metricThigh, metricShank, patient, calibration, manual] = await Promise.all([
    prisma.sensorSample.findMany({
      where: sampleWhere,
      orderBy: { recordedAt: "desc" },
      take: safeLimit,
    }),
    prisma.sensorSample.findMany({
      where: { ...sampleWhere, placement: "THIGH" },
      orderBy: { recordedAt: "desc" },
      take: liveSamplesPerSide,
    }),
    prisma.sensorSample.findMany({
      where: { ...sampleWhere, placement: "SHANK" },
      orderBy: { recordedAt: "desc" },
      take: liveSamplesPerSide,
    }),
    prisma.patient.findUnique({
      where: { id: patientId },
      select: { targetFlexion: true },
    }),
    calibrationQuery,
    prisma.kneeDataRecord.findMany({
      where: { patientId, source: "MANUAL", recordedAt: { lte: session?.endedAt ?? new Date() } },
      orderBy: { recordedAt: "desc" }, take: 12,
    }),
  ]);

  const serialized = samples.map(serializeSensorSample);
  const metricSamples = [...metricThigh, ...metricShank]
    .map(serializeSensorSample)
    .sort((a, b) => new Date(a.recordedAt).getTime() - new Date(b.recordedAt).getTime());
  const latestByPlacement = {
    THIGH: serialized.find((sample) => sample.placement === "THIGH") ?? null,
    SHANK: serialized.find((sample) => sample.placement === "SHANK") ?? null,
    BRACE: serialized.find((sample) => sample.placement === "BRACE") ?? null,
    UNKNOWN: serialized.find((sample) => sample.placement === "UNKNOWN") ?? null,
  };
  const latest = serialized[0] ?? null;
  const now = Date.now();
  const dualActive = isLivePair(latestByPlacement.THIGH, latestByPlacement.SHANK, now);
  const { metrics, clinicalRecords } = calculateLiveWindow({
    patientId,
    samples: metricSamples,
    clinicalRecords: manual.map(serializeKneeRecord),
    targetFlexion: patient?.targetFlexion,
    calibration,
  }, session?.status);

  return NextResponse.json({
    patientId,
    session,
    calibrationBaseline: displayBaseline(session, calibration,
      metricThigh[0] && serializeSensorSample(metricThigh[0]),
      metricShank[0] && serializeSensorSample(metricShank[0])),
    serverTime: Date.now(),
    placementRevision: session?.placementRevision ?? 0,
    updatedAt: latest?.recordedAt ?? new Date().toISOString(),
    sampleCount: session?.sampleCount ?? serialized.length,
    dualActive,
    mode: latest?.kneeAngleMode ?? (dualActive ? "DUAL_SENSOR" : latest ? "SINGLE_SENSOR_PROVISIONAL" : "UNKNOWN"),
    latest,
    latestByPlacement,
    samples: serialized,
    clinicalRecords,
    metrics,
  });
}

export async function POST(request: Request) {
  const parsed = sensorSampleSchema.safeParse(await request.json().catch(() => null));

  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid sensor sample payload", issues: parsed.error.flatten() }, { status: 400 });
  }

  const body = parsed.data;

  const unavailable = runtimeUnavailableResponse();
  if (unavailable) return unavailable;

  const unauthorized = await gatewayUnauthorizedResponse(request, body.patientId);
  if (unauthorized) return unauthorized;

  if (isDemoMode()) {
    const result = addDemoSensorSample(body);
    const sample = result.sample;
    if (result.duplicate && sample && !demoSampleMatchesPayload(sample, body)) {
      return NextResponse.json(
        { error: "gatewaySampleId was already used for a different sample", code: "SAMPLE_ID_CONFLICT" },
        { status: 409 },
      );
    }
    const receipt = sample ? {
      gatewaySampleId: sample.gatewaySampleId ?? null,
      captureSequence: sample.captureSequence ?? null,
      placement: sample.placement,
      recordedAt: sample.recordedAt,
      receivedAt: sample.receivedAt ?? new Date().toISOString(),
      ingestLatencyMs: sample.ingestLatencyMs ?? null,
      integrity: sample.ingestIntegrity ?? "UNVERIFIED",
      values: {
        roll: sample.roll,
        pitch: sample.pitch,
        yaw: sample.yaw,
        ax: sample.ax,
        ay: sample.ay,
        az: sample.az,
        gx: sample.gx,
        gy: sample.gy,
        gz: sample.gz,
      },
    } : null;
    if (sample && !result.duplicate) publishFrame(sample);
    return NextResponse.json({ ...result, receipt });
  }

  if (!body.deviceId || !body.sessionId) {
    return NextResponse.json({ error: "Device and session are required", code: "DEVICE_SESSION_REQUIRED" }, { status: 400 });
  }
  const forbidden = await gatewayDeviceUnauthorizedResponse(request, body.deviceId, body.patientId);
  if (forbidden) return forbidden;
  await ensureDemoPatients();

  const session = body.sessionId
    ? await prisma.sensorSession.findFirst({
        where: { id: body.sessionId, patientId: body.patientId },
        select: { source: true, status: true, placementRevision: true },
      })
    : null;

  if (body.sessionId && !session) {
    return NextResponse.json({ error: "Sensor session was not found for this patient" }, { status: 404 });
  }
  if (session && session.status !== "ACTIVE") {
    return NextResponse.json({ error: "Sensor session is not active", code: "SESSION_NOT_ACTIVE" }, { status: 409 });
  }
  if (session && session.placementRevision !== body.placementRevision) {
    return NextResponse.json(
      { error: "Sample placement revision does not match the active session", code: "PLACEMENT_REVISION_MISMATCH" },
      { status: 409 },
    );
  }
  const source = resolveSensorDataSource(session?.source, body.source);
  if (source === "HARDWARE" && body.deviceId && body.sessionId) {
    const activeBinding = await prisma.deviceBinding.findFirst({
      where: {
        patientId: body.patientId,
        deviceId: body.deviceId,
        placement: body.placement,
        placementRevision: body.placementRevision,
        active: true,
      },
      select: { id: true },
    });
    if (!activeBinding) {
      return NextResponse.json(
        { error: "Device placement does not match the active assignment", code: "DEVICE_PLACEMENT_MISMATCH" },
        { status: 409 },
      );
    }
  }

  const recordedAt = body.recordedAt ? new Date(body.recordedAt) : new Date();
  const ingestRaw = buildIngestRaw(body.raw, body.captureSequence);

  const sampleData: Prisma.SensorSampleCreateManyInput = {
    gatewaySampleId: body.gatewaySampleId ?? null,
    sessionId: body.sessionId ?? null,
    deviceId: body.deviceId ?? null,
    patientId: body.patientId,
    source,
    placement: body.placement,
    placementRevision: body.placementRevision,
    recordedAt,
    roll: body.roll ?? null,
    pitch: body.pitch ?? null,
    yaw: body.yaw ?? null,
    q0: body.q0 ?? null,
    q1: body.q1 ?? null,
    q2: body.q2 ?? null,
    q3: body.q3 ?? null,
    ax: body.ax ?? null,
    ay: body.ay ?? null,
    az: body.az ?? null,
    gx: body.gx ?? null,
    gy: body.gy ?? null,
    gz: body.gz ?? null,
    flexionAngle: body.flexionAngle ?? null,
    extensionAngle: body.extensionAngle ?? null,
    confidence: body.confidence ?? null,
    raw: ingestRaw as Prisma.InputJsonValue,
  };

  const closedDuringUpload = new Error("Session closed during upload");
  const result = await prisma.$transaction(async (transaction) => {
    const duplicate = Boolean(body.gatewaySampleId) && (
      await transaction.sensorSample.createMany({ data: sampleData, skipDuplicates: true })
    ).count === 0;
    const sample = body.gatewaySampleId
      ? await transaction.sensorSample.findUniqueOrThrow({ where: { gatewaySampleId: body.gatewaySampleId } })
      : await transaction.sensorSample.create({ data: sampleData });

    if (duplicate) {
      return { sample, kneeRecord: null, alert: null, duplicate: true };
    }

    if (body.sessionId) {
      // Serialize the final frame with session closure. Roll back the insert
      // if completion won the race after the initial authorization check.
      const updated = await transaction.sensorSession.updateMany({
        where: { id: body.sessionId, patientId: body.patientId, status: "ACTIVE", placementRevision: body.placementRevision },
        data: { sampleCount: { increment: 1 } },
      });
      if (!updated.count) throw closedDuringUpload;
    }

    if (body.deviceId) {
      await transaction.device.updateMany({
        where: { id: body.deviceId, OR: [{ lastSeenAt: null }, { lastSeenAt: { lte: recordedAt } }] },
        data: {
          batteryLevel: body.batteryLevel ?? undefined,
          signalStrength: body.signalStrength ?? undefined,
          lastSeenAt: recordedAt,
          status: typeof body.batteryLevel === "number" && body.batteryLevel <= 20 ? "LOW_BATTERY" : "ONLINE",
        },
      });
    }

    // A versioned callback cannot establish repetitions or duration. Publish
    // only the finalized summary after the whole session passes evaluation.
    if (measurementVersion(body.raw).angleVersion) {
      return { sample, kneeRecord: null, alert: null, duplicate: false };
    }

    const currentMode = resolveKneeAngleMode(body.raw, body.confidence);
    const oppositePlacement = body.placement === "THIGH" ? "SHANK" : body.placement === "SHANK" ? "THIGH" : null;
    const calibration = source === "HARDWARE" && oppositePlacement
      ? await transaction.calibrationRecord.findFirst({
          where: {
            patientId: body.patientId,
            sessionId: body.sessionId ?? null,
            placementRevision: body.placementRevision,
          },
          orderBy: { createdAt: "desc" },
          select: { quality: true, thighDeviceId: true, shankDeviceId: true, baseline: true },
        })
      : null;
    const expectedOppositeDeviceId = oppositePlacement === "THIGH"
      ? calibration?.thighDeviceId
      : oppositePlacement === "SHANK"
        ? calibration?.shankDeviceId
        : null;
    const [currentBinding, oppositeCandidates] = calibration && body.deviceId && expectedOppositeDeviceId
      ? await Promise.all([
          transaction.deviceBinding.findFirst({
            where: {
              patientId: body.patientId,
              deviceId: body.deviceId,
              placement: body.placement,
              placementRevision: body.placementRevision,
              active: true,
            },
            select: { id: true },
          }),
          transaction.sensorSample.findMany({
            where: {
              patientId: body.patientId,
              source: "HARDWARE",
              placement: oppositePlacement!,
              placementRevision: body.placementRevision,
              sessionId: body.sessionId ?? null,
              deviceId: expectedOppositeDeviceId,
              confidence: { gte: 0.7 },
              flexionAngle: { not: null },
              recordedAt: {
                gte: new Date(recordedAt.getTime() - 200),
                lte: new Date(recordedAt.getTime() + 200),
              },
            },
            orderBy: { recordedAt: "desc" },
            take: 4,
          }),
        ])
      : [null, []];
    const oppositeSample = oppositeCandidates
      .filter(candidate => !measurementIssue([
        { placement: body.placement, ...measurementVersion(body.raw) },
        { placement: candidate.placement, ...measurementVersion(candidate.raw) },
      ], calibration?.baseline))
      .filter((candidate) => resolveKneeAngleMode(candidate.raw, candidate.confidence) === "DUAL_SENSOR")
      .sort((a, b) => Math.abs(a.recordedAt.getTime() - recordedAt.getTime()) - Math.abs(b.recordedAt.getTime() - recordedAt.getTime()))[0] ?? null;
    const trustedPairAngle = resolveTrustedClinicalPairAngle({
      current: {
        ...measurementVersion(body.raw),
        ax: body.ax, ay: body.ay, az: body.az,
        roll: body.roll, pitch: body.pitch, yaw: body.yaw,
        source,
        placement: body.placement,
        deviceId: body.deviceId,
        recordedAt,
        flexionAngle: body.flexionAngle,
        confidence: body.confidence,
        kneeAngleMode: currentMode,
      },
      opposite: oppositeSample ? {
        ...measurementVersion(oppositeSample.raw),
        ax: oppositeSample.ax, ay: oppositeSample.ay, az: oppositeSample.az,
        roll: oppositeSample.roll, pitch: oppositeSample.pitch, yaw: oppositeSample.yaw,
        source: oppositeSample.source,
        placement: oppositeSample.placement,
        deviceId: oppositeSample.deviceId,
        recordedAt: oppositeSample.recordedAt,
        flexionAngle: oppositeSample.flexionAngle,
        confidence: oppositeSample.confidence,
        kneeAngleMode: resolveKneeAngleMode(oppositeSample.raw, oppositeSample.confidence),
      } : null,
      calibration,
      currentBindingMatches: Boolean(currentBinding),
    });

    const nearbyClinicalRecord = trustedPairAngle !== null
      ? await transaction.kneeDataRecord.findFirst({
          where: {
            patientId: body.patientId,
            source,
            recordedAt: {
              gt: new Date(recordedAt.getTime() - clinicalRecordIntervalMs),
              lt: new Date(recordedAt.getTime() + clinicalRecordIntervalMs),
            },
          },
          select: { id: true },
        })
      : null;

    const shouldCreateKneeRecord = trustedPairAngle !== null && !nearbyClinicalRecord
      && !!body.deviceId && !!expectedOppositeDeviceId
      && healthyPairWindow(await transaction.sensorSample.findMany({
        where: {
          patientId: body.patientId, sessionId: body.sessionId ?? null, source,
          placementRevision: body.placementRevision,
          deviceId: { in: [body.deviceId, expectedOppositeDeviceId] },
          recordedAt: { gte: new Date(recordedAt.getTime() - 1000), lte: recordedAt },
        },
        orderBy: { recordedAt: "asc" },
        select: {
          recordedAt: true, deviceId: true, placement: true, roll: true, pitch: true, yaw: true,
          ax: true, ay: true, az: true, gx: true, gy: true, gz: true,
        },
      }));

    const kneeRecord = shouldCreateKneeRecord
      ? await transaction.kneeDataRecord.create({
          data: {
            patientId: body.patientId,
            flexionAngle: trustedPairAngle!,
            extensionAngle: Math.max(0, body.extensionAngle ?? 0),
            activityFrequency: null,
            activityDuration: null,
            painScore: null,
            batteryLevel: body.batteryLevel ?? null,
            signalStrength: body.signalStrength ?? null,
            source,
            recordedAt,
          },
        })
      : null;

    // Individual extension frames cannot establish a session's peak flexion.
    const alert = null;

    return { sample, kneeRecord, alert, duplicate: false };
  }).catch(error => {
    if (error === closedDuringUpload) return null;
    throw error;
  });

  if (!result) return NextResponse.json({ error: "Sensor session is not active", code: "SESSION_NOT_ACTIVE" }, { status: 409 });
  const { sample, kneeRecord, alert, duplicate } = result;

  if (duplicate && (
    sample.patientId !== body.patientId
    || sample.deviceId !== (body.deviceId ?? null)
    || sample.sessionId !== (body.sessionId ?? null)
    || sample.placementRevision !== body.placementRevision
    || sample.source !== source
    || sample.flexionAngle !== (body.flexionAngle ?? null)
    || sample.extensionAngle !== (body.extensionAngle ?? null)
    || sample.confidence !== (body.confidence ?? null)
    || resolveKneeAngleMode(sample.raw, sample.confidence) !== resolveKneeAngleMode(body.raw, body.confidence)
    || !sampleMatchesPayload(sample, { ...body, recordedAt })
  )) {
    return NextResponse.json(
      { error: "gatewaySampleId was already used for a different sample", code: "SAMPLE_ID_CONFLICT" },
      { status: 409 },
    );
  }

  const receipt = buildUploadReceipt(sample);
  if (!duplicate) publishFrame(serializeSensorSample(sample));

  return NextResponse.json({
    duplicate,
    receipt,
    sample: {
      id: sample.id,
      gatewaySampleId: sample.gatewaySampleId,
      patientId: sample.patientId,
      deviceId: sample.deviceId,
      sessionId: sample.sessionId,
      placement: sample.placement,
      source: sample.source,
      recordedAt: sample.recordedAt.toISOString(),
      receivedAt: sample.createdAt.toISOString(),
      flexionAngle: sample.flexionAngle,
      confidence: sample.confidence,
    },
    record: kneeRecord ? serializeKneeRecord(kneeRecord) : null,
    alert,
  });
}

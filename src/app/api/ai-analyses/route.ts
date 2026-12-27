import { NextResponse } from "next/server";
import { z } from "zod";

import { runtimeUnavailableResponse } from "@/lib/api-runtime";
import { buildAiProviderEvidence, canAnalyzeSession } from "@/lib/ai-evidence";
import { generateClinicalAiAnalysis } from "@/lib/ai-provider";
import { addDemoAiAnalysis, getDemoAnalysisSession } from "@/lib/demo-store";
import { isDemoMode } from "@/lib/env";
import { prisma } from "@/lib/prisma";
import { calculateRehabMetrics, evidencePairs } from "@/lib/rehab-metrics";
import { type AiAnalysisItem, type KneeDataPoint, type SensorSampleItem } from "@/lib/rehab";
import { readSampleProvenance } from "@/lib/sensor-receipt";
import { requestCanAccessPatient } from "@/lib/server-access";

const analysisRequestSchema = z.object({
  patientId: z.string().min(1).max(128),
  sessionId: z.string().min(1).max(128).optional(),
});

function analysisStatus(score: number) {
  if (score >= 80) return "HIGH_CONFIDENCE";
  if (score >= 55) return "MEDIUM_CONFIDENCE";
  return "LOW_CONFIDENCE";
}

function rawMode(raw: unknown): SensorSampleItem["kneeAngleMode"] {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const mode = (raw as Record<string, unknown>).kneeAngleMode;
  return mode === "DUAL_SENSOR" || mode === "SINGLE_SENSOR_PROVISIONAL" || mode === "UNKNOWN"
    ? mode
    : null;
}

function metricSample(sample: {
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
  return {
    id: sample.id,
    ...readSampleProvenance(sample),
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
    kneeAngleMode: rawMode(sample.raw),
    clinicalEligible: typeof sample.confidence === "number" && sample.confidence >= 0.7,
  };
}

function serializeAnalysis(analysis: {
  id: string;
  patientId: string;
  patientName: string;
  flexionAngle: number;
  activityFrequency: number;
  activityDuration: number;
  painScore: number;
  provider: string;
  report: string;
  recommendation: string;
  createdAt: Date;
}): AiAnalysisItem {
  return { ...analysis, createdAt: analysis.createdAt.toISOString() };
}

async function getDatabaseAnalysisSession(patientId: string, sessionId?: string) {
  const [patient, session] = await Promise.all([
    prisma.patient.findUnique({ where: { id: patientId } }),
    prisma.sensorSession.findFirst({
      where: { patientId, source: "HARDWARE", ...(sessionId ? { id: sessionId } : {}) },
      orderBy: { startedAt: "desc" },
    }),
  ]);
  if (!patient || !session) return null;

  const [samples, calibration, clinicalRecords] = await Promise.all([
    prisma.sensorSample.findMany({
      where: {
        patientId,
        sessionId: session.id,
        placementRevision: session.placementRevision,
        source: "HARDWARE",
      },
      orderBy: { recordedAt: "asc" },
    }),
    prisma.calibrationRecord.findFirst({
      where: {
        sessionId: session.id,
        patientId,
        placementRevision: session.placementRevision,
      },
      orderBy: { createdAt: "desc" },
      select: { quality: true, thighDeviceId: true, shankDeviceId: true, baseline: true },
    }),
    prisma.kneeDataRecord.findMany({
      where: { patientId, source: "MANUAL", recordedAt: { lte: session.endedAt ?? new Date() } },
      orderBy: { recordedAt: "desc" },
      take: 12,
    }),
  ]);

  const serializedSamples = samples.map(metricSample);
  const records: KneeDataPoint[] = clinicalRecords.map((record) => ({
    ...record,
    recordedAt: record.recordedAt.toISOString(),
  })).reverse();
  return { patient, session, serializedSamples, calibration, records };
}

export async function POST(request: Request) {
  const parsed = analysisRequestSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid AI analysis payload", issues: parsed.error.flatten() }, { status: 400 });
  }
  const unavailable = runtimeUnavailableResponse();
  if (unavailable) return unavailable;
  const { patientId, sessionId } = parsed.data;
  if (!await requestCanAccessPatient(request, patientId, true)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const demo = isDemoMode();
  const input = demo ? getDemoAnalysisSession(patientId, sessionId) : await getDatabaseAnalysisSession(patientId, sessionId);
  if (!input) {
    return NextResponse.json({ error: "尚无可分析的真实硬件训练会话。", code: "HARDWARE_SESSION_REQUIRED" }, { status: 404 });
  }
  const { patient, session, serializedSamples, calibration, records } = input;
  const metrics = calculateRehabMetrics({
    patientId: patient.id,
    samples: serializedSamples,
    clinicalRecords: records,
    targetFlexion: patient.targetFlexion,
    calibration,
    now: session.status === "COMPLETED" && session.endedAt ? session.endedAt : new Date(),
  });

  if (!canAnalyzeSession(session.status, metrics)) {
    return NextResponse.json({
      code: "SESSION_NOT_ELIGIBLE",
      error: session.status === "ABORTED" ? "本次训练已中止，无法生成分析。"
        : "暂时无法分析，请检查两只设备的校准和同步状态，并确认已完成一次屈伸。",
      quality: metrics.dataQuality,
    }, { status: 409 });
  }
  const evidenceSamples = evidencePairs(serializedSamples);
  const evidence = buildAiProviderEvidence({
    targetFlexion: patient.targetFlexion,
    surgicalSide: patient.surgicalSide,
    sessionStatus: session.status,
    sessionStartedAt: session.startedAt,
    sessionEndedAt: session.endedAt,
    metrics,
    samples: evidenceSamples,
  });

  const draft = await generateClinicalAiAnalysis(evidence);
  const data = {
    patientId: patient.id,
    patientName: patient.name,
    sessionId: session.id,
    confidence: Math.max(0, Math.min(1, metrics.dataQuality.score / 100)),
    status: analysisStatus(metrics.dataQuality.score),
    flexionAngle: metrics.rom.peakFlexion ?? 0,
    activityFrequency: metrics.training.repetitions ?? 0,
    activityDuration: Math.round((metrics.training.activeDurationSeconds ?? 0) / 60),
    painScore: records.at(-1)?.painScore ?? 0,
    ...draft,
  };
  const analysis = demo ? addDemoAiAnalysis(data) : serializeAnalysis(await prisma.aiAnalysis.create({ data }));
  return NextResponse.json({ ...analysis, placementRevision: session.placementRevision, quality: metrics.dataQuality });
}

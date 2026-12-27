import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { buildAiProviderEvidence, canAnalyzeSession } from "@/lib/ai-evidence";
import { generateClinicalAiAnalysis } from "@/lib/ai-provider";
import { runtimeUnavailableResponse } from "@/lib/api-runtime";
import { authRoleCookie, isUserRole } from "@/lib/auth";
import { isDemoMode } from "@/lib/env";
import { evidenceDiagnostics } from "@/lib/evidence-diagnostics";
import { localEvidencePackageSchema } from "@/lib/evidence-package";
import { getGatewayGrant, grantAllows } from "@/lib/gateway-auth";
import { isCorruptSixAxisFrame } from "@/lib/imu-health";
import { measurementVersion } from "@/lib/measurement-version";
import { gravityTiltFlexion } from "@/lib/pose-consistency";
import type { SensorSampleItem } from "@/lib/rehab";
import { calculateRehabMetrics, evidencePairs, matchSensorFrames } from "@/lib/rehab-metrics";
import { getDataAccessContext } from "@/lib/server-access";

const limit = 5 * 1024 * 1024;
const angle = z.number().min(-180).max(180);
const offset = z.object({ roll: angle, pitch: angle, yaw: angle.default(0) }).strict();
const schema = z.object({
  evidencePackage: localEvidencePackageSchema,
  softwareZeroOffsets: z.object({ THIGH: offset.optional(), SHANK: offset.optional() }).strict().optional(),
  targetFlexion: z.number().min(60).max(150).optional(),
  surgicalSide: z.enum(["LEFT", "RIGHT", "BILATERAL", "UNKNOWN"]).default("UNKNOWN"),
}).strict();

async function readBody(request: Request) {
  if (Number(request.headers.get("content-length")) > limit) return undefined;
  const reader = request.body?.getReader();
  if (!reader) return null;
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let bytes = 0;
  let text = "";
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > limit) {
        void reader.cancel().catch(() => undefined);
        return undefined;
      }
      text += decoder.decode(value, { stream: true });
    }
    return JSON.parse(text + decoder.decode()) as unknown;
  } catch {
    return null;
  } finally {
    reader.releaseLock();
  }
}

async function diagnose({ evidencePackage: pkg, softwareZeroOffsets, targetFlexion, surgicalSide }: z.infer<typeof schema>) {
  const { session } = pkg;
  const devices = evidenceDiagnostics(pkg.samples, softwareZeroOffsets);
  const slipEvents = devices[0]?.slipEvents ?? [];
  const cutoff = slipEvents.length ? Date.parse(slipEvents[0].recordedAt) - 300 : Infinity;
  const angleVersion = "gravity-tilt-v2";
  const samples: SensorSampleItem[] = pkg.samples.map(row => ({
    ...row,
    ...measurementVersion({
      angleVersion, zeroGeneration: "legacy",
      softwareZero: softwareZeroOffsets?.[row.placement] ?? { roll: 0, pitch: 0, yaw: 0 },
    }),
    sessionId: session.id, patientId: session.subjectId, source: session.source,
    flexionAngle: null, extensionAngle: null, confidence: null, clinicalEligible: false,
    batteryLevel: null, signalStrength: null, kneeAngleMode: "DUAL_SENSOR",
  }));
  // Keep the original timeline for the Wave A impact and corruption gates.
  const clean = samples.filter(s => Date.parse(s.recordedAt) <= cutoff && !isCorruptSixAxisFrame(s));
  for (const { thigh, shank } of matchSensorFrames(clean)) {
    const flexion = gravityTiltFlexion(thigh, shank);
    if (flexion === null) continue;
    for (const frame of [thigh, shank]) {
      frame.flexionAngle = flexion;
      frame.confidence = 0.7; // Minimum input for pair reconstruction only, never a calibration grant.
      frame.clinicalEligible = true;
    }
  }
  const endedAt = session.endedAt ? new Date(session.endedAt) : null;
  const metrics = calculateRehabMetrics({
    samples, clinicalRecords: [], targetFlexion, patientId: session.subjectId,
    now: endedAt ?? new Date(pkg.exportedAt),
  });
  const reconstructionNote = [
    "v1 回放无校准质量记录，配对置信度按重建下限 0.7 估算，仅供技术复核。",
    softwareZeroOffsets?.THIGH && softwareZeroOffsets.SHANK ? "采用所提供的双侧零偏。" : "未提供零偏的部位按零偏为 0 估算。",
    targetFlexion === undefined ? "110° 为系统参考值，未提供个体目标。" : "",
  ].join("");
  const evidence = buildAiProviderEvidence({
    surgicalSide, targetFlexion: metrics.rom.targetFlexion, sessionStatus: session.status,
    sessionStartedAt: new Date(session.startedAt), sessionEndedAt: endedAt,
    metrics, samples: evidencePairs(samples),
  });
  const analysis = await generateClinicalAiAnalysis({ ...evidence, reconstructionNote });
  return {
    angleVersion, reconstructionNote,
    devices: devices.map(({ axes, health, findings }) => ({ axes, health, findings })),
    cleanGravityTiltRomDeg: devices[0]?.cleanGravityTiltRomDeg ?? null, slipEvents,
    metrics, qualityGate: { passed: canAnalyzeSession(session.status, metrics), ...metrics.dataQuality },
    analysis,
  };
}

export type Diagnosis = Awaited<ReturnType<typeof diagnose>>;

export async function POST(request: Request) {
  const unavailable = runtimeUnavailableResponse();
  if (unavailable) return unavailable;
  const demo = isDemoMode();
  const bearer = request.headers.has("authorization");
  const grant = bearer && !demo ? await getGatewayGrant(request) : null;
  const loggedIn = demo
    ? isUserRole(new NextRequest(request.url, { headers: request.headers }).cookies.get(authRoleCookie)?.value)
    : !bearer && await getDataAccessContext({ requireDemoLogin: true });
  if (!grant && !loggedIn) return NextResponse.json({ error: "请先登录或使用有效网关凭据" }, { status: 401 });

  const body = await readBody(request);
  if (body === undefined) return NextResponse.json({ error: "证据包请求超过 5 MB" }, { status: 413 });
  const parsed = schema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: "证据包或诊断参数无效" }, { status: 400 });
  const { session, samples } = parsed.data.evidencePackage;
  if (grant && (!grantAllows(grant, session.subjectId) || samples.some(s => !grant.deviceSerials.includes(s.deviceId)))) {
    return NextResponse.json({ error: "网关授权范围不匹配" }, { status: 403 });
  }
  return NextResponse.json(await diagnose(parsed.data), { headers: { "Cache-Control": "no-store" } });
}

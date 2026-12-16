import { NextResponse } from "next/server";
import { z } from "zod";

import { addDemoKneeRecord } from "@/lib/demo-store";
import { runtimeUnavailableResponse } from "@/lib/api-runtime";
import { isDemoMode } from "@/lib/env";
import { prisma } from "@/lib/prisma";
import { alertCooldownMs } from "@/lib/sensor-ingestion";
import { assessKneeRecord } from "@/lib/rehab";
import { requestCanAccessPatient } from "@/lib/server-access";

const numeric = z.union([z.number(), z.string().trim().min(1)]).transform(Number);
const kneeRecordSchema = z.object({
  patientId: z.string().min(1),
  flexionAngle: numeric.pipe(z.number().min(0).max(150)),
  extensionAngle: numeric.pipe(z.number().min(-20).max(40)).optional(),
  activityFrequency: numeric.pipe(z.number().int().min(0).max(300)),
  activityDuration: numeric.pipe(z.number().int().min(0).max(1440)),
  painScore: numeric.pipe(z.number().int().min(0).max(10)).optional(),
  batteryLevel: numeric.pipe(z.number().int().min(0).max(100)).optional(),
  signalStrength: numeric.pipe(z.number().int().min(0).max(100)).optional(),
  source: z.enum(["SMART_BRACE", "HARDWARE", "MANUAL", "DEMO"]).optional(),
  recordedAt: z.string().datetime().refine(value => Date.parse(value) <= Date.now()).optional(),
});

export async function POST(request: Request) {
  const parsed = kneeRecordSchema.safeParse(await request.json().catch(() => null));

  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid knee record payload", issues: parsed.error.flatten() }, { status: 400 });
  }

  const body = parsed.data;

  if (!isDemoMode() && body.source && body.source !== "MANUAL") {
    return NextResponse.json({ error: "Device provenance is accepted only through the sensor ingestion API" }, { status: 403 });
  }

  if (!isDemoMode() && (body.painScore === undefined || body.extensionAngle === undefined)) {
    return NextResponse.json({ error: "Manual pain and extension measurements are required" }, { status: 400 });
  }

  const unavailable = runtimeUnavailableResponse();
  if (unavailable) return unavailable;

  if (isDemoMode()) {
    return NextResponse.json(addDemoKneeRecord(body));
  }

  if (!await requestCanAccessPatient(request, body.patientId)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { record, alertLog } = await prisma.$transaction(async tx => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${"patient:" + body.patientId}))`;
    const record = await tx.kneeDataRecord.create({
      data: {
        ...body, source: "MANUAL", extensionAngle: body.extensionAngle ?? 0,
        painScore: body.painScore ?? 0, batteryLevel: body.batteryLevel ?? null,
        signalStrength: body.signalStrength ?? 96,
        recordedAt: body.recordedAt ? new Date(body.recordedAt) : new Date(),
      },
    });
    const alert = assessKneeRecord(record);
    if (!alert) return { record, alertLog: null };
    // Keep every observation. Coalesce only identical open reminders, never a changed pain score.
    const existing = await tx.alertLog.findFirst({
      where: { patientId: record.patientId, type: alert.type, metric: alert.metric,
        status: { not: "RESOLVED" }, createdAt: { gte: new Date(Date.now() - alertCooldownMs) } },
      orderBy: { createdAt: "desc" },
    });
    const alertLog = existing?.value === alert.value ? existing
      : await tx.alertLog.create({ data: { patientId: record.patientId, ...alert } });
    return { record, alertLog };
  });

  return NextResponse.json({
    record: {
      id: record.id,
      patientId: record.patientId,
      flexionAngle: record.flexionAngle,
      extensionAngle: record.extensionAngle,
      activityFrequency: record.activityFrequency,
      activityDuration: record.activityDuration,
      painScore: record.painScore,
      batteryLevel: record.batteryLevel,
      signalStrength: record.signalStrength,
      source: record.source,
      recordedAt: record.recordedAt.toISOString(),
    },
    alert: alertLog
      ? {
          id: alertLog.id,
          patientId: alertLog.patientId,
          type: alertLog.type,
          severity: alertLog.severity,
          status: alertLog.status,
          title: alertLog.title,
          message: alertLog.message,
          metric: alertLog.metric,
          value: alertLog.value,
          threshold: alertLog.threshold,
          createdAt: alertLog.createdAt.toISOString(),
        }
      : null,
  });
}

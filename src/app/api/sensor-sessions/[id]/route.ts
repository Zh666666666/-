import { NextResponse } from "next/server";
import { z } from "zod";

import { finishDemoSensorSession } from "@/lib/demo-store";
import { runtimeUnavailableResponse } from "@/lib/api-runtime";
import { gatewayUnauthorizedResponse } from "@/lib/gateway-auth";
import { isDemoMode } from "@/lib/env";
import { serializeSensorSession } from "@/lib/hardware";
import { prisma } from "@/lib/prisma";
import { sessionFlexionReview } from "@/lib/rehab-metrics";
import { canAnalyzeSession } from "@/lib/ai-evidence";
import { alertCooldownMs } from "@/lib/sensor-ingestion";
import { sessionHistoryPoint } from "@/lib/session-history";
import { evaluateSensorSession, familyStatus, scheduleSensorDataPurge } from "@/lib/session-evaluation";

const sessionUpdateSchema = z.object({
  status: z.enum(["COMPLETED", "ABORTED"]).optional().default("COMPLETED"),
});

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const parsed = sessionUpdateSchema.safeParse(await request.json().catch(() => null));

  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid sensor session update", issues: parsed.error.flatten() }, { status: 400 });
  }

  const status = parsed.data.status;

  const unavailable = runtimeUnavailableResponse();
  if (unavailable) return unavailable;

  const unauthorized = await gatewayUnauthorizedResponse(request);
  if (unauthorized) return unauthorized;

  if (isDemoMode()) {
    const session = finishDemoSensorSession(id, status);
    return session ? NextResponse.json(session) : NextResponse.json({ error: "Sensor session not found" }, { status: 404 });
  }

  const existing = await prisma.sensorSession.findUnique({ where: { id }, select: { patientId: true } });
  if (!existing) return NextResponse.json({ error: "Sensor session not found" }, { status: 404 });
  const forbidden = await gatewayUnauthorizedResponse(request, existing.patientId);
  if (forbidden) return forbidden;

  const session = await prisma.sensorSession.findUniqueOrThrow({ where: { id } });
  if (session.status !== "ACTIVE" && session.status !== status) {
    return NextResponse.json({ error: "Session already closed" }, { status: 409 });
  }
  if (session.summary) return NextResponse.json(serializeSensorSession(session));
  await prisma.sensorSession.updateMany({
    where: { id, status: "ACTIVE" }, data: { status, endedAt: new Date() },
  });

  const evaluation = await evaluateSensorSession(session.id);
  const review = status === "COMPLETED" && evaluation ? sessionFlexionReview(evaluation.metrics) : null;
  const summary = evaluation ? {
    status: review ? "NEEDS_ATTENTION" : familyStatus(evaluation.metrics, status === "ABORTED"),
    metrics: evaluation.metrics,
    historyPoint: sessionHistoryPoint(evaluation.session, evaluation.samples, evaluation.metrics),
    generatedAt: new Date().toISOString(),
    retention: { rawFramesHours: 72, summaryDays: 15 },
  } : null;
  let newlyFinalized = false;
  const finalized = summary
    ? await prisma.$transaction(async tx => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${"patient:" + session.patientId}))`;
        const current = await tx.sensorSession.findUniqueOrThrow({ where: { id } });
        if (current.summary || current.status !== status) return current;
        if (review && !await tx.alertLog.findFirst({ where: {
          patientId: session.patientId, type: review.type, status: { not: "RESOLVED" },
          createdAt: { gte: new Date(Date.now() - alertCooldownMs) },
        } })) {
          await tx.alertLog.create({ data: { patientId: session.patientId, ...review } });
        }
        newlyFinalized = true;
        return tx.sensorSession.update({ where: { id }, data: { summary } });
      })
    : session;
  scheduleSensorDataPurge();

  if (finalized.status !== status) return NextResponse.json({ error: "Session already closed" }, { status: 409 });
  if (newlyFinalized && status === "COMPLETED" && evaluation && canAnalyzeSession(status, evaluation.metrics)) {
    const target = new URL("/api/ai-analyses", request.url);
    void fetch(target, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: request.headers.get("authorization") ?? "",
      },
      body: JSON.stringify({ patientId: session.patientId, sessionId: session.id }),
    }).catch((error) => console.error(
      "Automatic AI analysis failed",
      error instanceof Error ? error.message : "unknown error",
    ));
  }

  return NextResponse.json(serializeSensorSession(finalized));
}

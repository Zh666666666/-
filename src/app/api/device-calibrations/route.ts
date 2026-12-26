import { NextResponse } from "next/server";
import { z } from "zod";

import { canAccessPatient } from "@/lib/access-control";
import { addDemoCalibrationRecord, getDemoCalibrationRecords } from "@/lib/demo-store";
import { ensureDemoPatients } from "@/lib/data";
import { runtimeUnavailableResponse } from "@/lib/api-runtime";
import { isDemoMode } from "@/lib/env";
import { serializeCalibrationRecord } from "@/lib/hardware";
import { prisma } from "@/lib/prisma";
import { isJsonWithinBytes } from "@/lib/request-limits";
import { getDataAccessContext, requestCanAccessPatient } from "@/lib/server-access";

const calibrationSchema = z.object({
  patientId: z.string().min(1),
  sessionId: z.string().optional().nullable(),
  thighDeviceId: z.string().optional().nullable(),
  shankDeviceId: z.string().optional().nullable(),
  placementRevision: z.coerce.number().int().nonnegative().optional().default(0),
  quality: z.enum(["PENDING", "GOOD", "FAIR", "POOR"]).optional(),
  zeroFlexionAngle: z.coerce.number().min(-30).max(30).optional(),
  baseline: z.unknown().refine((value) => isJsonWithinBytes(value), "baseline is too large").optional(),
  notes: z.string().max(2000).optional().nullable(),
});

export async function GET(request: Request) {
  const url = new URL(request.url);
  const patientId = url.searchParams.get("patientId");

  if (!patientId) {
    return NextResponse.json({ error: "patientId is required" }, { status: 400 });
  }

  const unavailable = runtimeUnavailableResponse();
  if (unavailable) return unavailable;

  if (isDemoMode()) {
    return NextResponse.json(getDemoCalibrationRecords(patientId));
  }

  const access = await getDataAccessContext();
  if (!access) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!canAccessPatient(access, patientId)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const records = await prisma.calibrationRecord.findMany({
    where: { patientId },
    orderBy: { createdAt: "desc" },
    take: 10,
  });

  return NextResponse.json(records.map(serializeCalibrationRecord));
}

export async function POST(request: Request) {
  const parsed = calibrationSchema.safeParse(await request.json().catch(() => null));

  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid calibration payload", issues: parsed.error.flatten() }, { status: 400 });
  }

  const body = parsed.data;

  const unavailable = runtimeUnavailableResponse();
  if (unavailable) return unavailable;

  if (isDemoMode()) {
    return NextResponse.json(addDemoCalibrationRecord(body));
  }

  if (!await requestCanAccessPatient(request, body.patientId, true)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  await ensureDemoPatients();

  const activeBindings = await prisma.deviceBinding.findMany({
    where: {
      patientId: body.patientId,
      placementRevision: body.placementRevision,
      active: true,
      placement: { in: ["THIGH", "SHANK"] },
    },
    select: { deviceId: true, placement: true },
  });
  const activeThigh = activeBindings.find((binding) => binding.placement === "THIGH")?.deviceId ?? null;
  const activeShank = activeBindings.find((binding) => binding.placement === "SHANK")?.deviceId ?? null;
  if (
    (body.quality ?? "GOOD") === "GOOD"
    && (!activeThigh || !activeShank || body.thighDeviceId !== activeThigh || body.shankDeviceId !== activeShank)
  ) {
    return NextResponse.json(
      { error: "Calibration devices do not match the active placement revision", code: "CALIBRATION_BINDING_MISMATCH" },
      { status: 409 },
    );
  }

  if (body.sessionId && !await prisma.sensorSession.findFirst({
    where: { id: body.sessionId, patientId: body.patientId, placementRevision: body.placementRevision, status: "ACTIVE" },
  })) {
    return NextResponse.json({ error: "No matching active session for this placement" }, { status: 409 });
  }
  const requestedDevices = [body.thighDeviceId, body.shankDeviceId].filter((id): id is string => Boolean(id));
  if (requestedDevices.length && await prisma.device.count({ where: { id: { in: requestedDevices }, ownerPatientId: body.patientId } }) !== new Set(requestedDevices).size) {
    return NextResponse.json({ error: "Device does not belong to patient" }, { status: 403 });
  }

  const record = await prisma.calibrationRecord.create({
    data: {
      patientId: body.patientId,
      sessionId: body.sessionId ?? null,
      thighDeviceId: body.thighDeviceId ?? null,
      shankDeviceId: body.shankDeviceId ?? null,
      placementRevision: body.placementRevision,
      quality: body.quality ?? "GOOD",
      zeroFlexionAngle: body.zeroFlexionAngle ?? 0,
      baseline: body.baseline == null ? undefined : body.baseline,
      notes: body.notes ?? null,
    },
  });

  return NextResponse.json(serializeCalibrationRecord(record));
}

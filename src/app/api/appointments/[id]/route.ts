import { NextResponse } from "next/server";
import { z } from "zod";

import { getDemoProfile, updateDemoAppointment } from "@/lib/demo-store";
import { updateOrNull } from "@/lib/api-errors";
import { runtimeUnavailableResponse } from "@/lib/api-runtime";
import { isDemoMode } from "@/lib/env";
import { prisma } from "@/lib/prisma";
import { getDataAccessContext } from "@/lib/server-access";
import { accessiblePatientIds } from "@/lib/access-control";

const appointmentUpdateSchema = z.object({
  status: z.enum(["CONFIRMED", "REJECTED", "CANCELLED"]),
  nurseName: z.string().optional().nullable(),
  scheduledTime: z.string().datetime().optional().nullable(),
  responseNote: z.string().optional().nullable(),
});

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const parsed = appointmentUpdateSchema.safeParse(await request.json().catch(() => null));

  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid appointment update", issues: parsed.error.flatten() }, { status: 400 });
  }

  const body = parsed.data;

  const unavailable = runtimeUnavailableResponse();
  if (unavailable) return unavailable;

  const access = await getDataAccessContext({ requireDemoLogin: true });
  if (!access) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const family = access.role === "family";
  if (family !== (body.status === "CANCELLED") || (family && Object.keys(body).length !== 1)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const missing = () => NextResponse.json({ error: "Appointment not found" }, { status: 404 });
  const conflict = () => NextResponse.json({ error: "Appointment is no longer pending" }, { status: 409 });
  if (isDemoMode()) {
    const patientId = family ? getDemoProfile("family")?.patientId : undefined;
    if (family && !patientId) return missing();
    const appointment = updateDemoAppointment(id, body, patientId ?? undefined);
    if (!appointment) return missing();
    if (appointment === "conflict") return conflict();
    return NextResponse.json(appointment);
  }

  const scope = {
    id,
    ...(access.unrestricted ? {} : { patientId: { in: accessiblePatientIds(access) ?? [] } }),
    patient: family
      ? { profiles: { some: { userId: access.userId } } }
      : { primaryNurseUserId: access.userId },
  };
  const author = family ? null : await prisma.profile.findUnique({
    where: { userId: access.userId }, select: { name: true },
  });
  if (!family && !author) return NextResponse.json({ error: "Nurse profile not found" }, { status: 403 });
  const appointment = await updateOrNull(prisma.appointment.update({
    where: { ...scope, status: "PENDING" },
    data: author ? {
      status: body.status,
      nurseName: author.name,
      scheduledTime: body.scheduledTime ? new Date(body.scheduledTime) : null,
      responseNote: body.responseNote ?? null,
    } : { status: "CANCELLED" },
  }));

  if (!appointment) {
    const visible = await prisma.appointment.findFirst({ where: scope, select: { id: true } });
    return visible ? conflict() : missing();
  }

  return NextResponse.json({
    id: appointment.id,
    patientName: appointment.patientName,
    patientPhone: appointment.patientPhone,
    expectedTime: appointment.expectedTime.toISOString(),
    description: appointment.description,
    status: appointment.status,
    nurseName: appointment.nurseName,
    scheduledTime: appointment.scheduledTime?.toISOString() ?? null,
    responseNote: appointment.responseNote,
    createdAt: appointment.createdAt.toISOString(),
    updatedAt: appointment.updatedAt.toISOString(),
  });
}

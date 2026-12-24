import { Prisma } from "@prisma/client";
import { NextResponse } from "next/server";

import { accessiblePatientIds } from "@/lib/access-control";
import { runtimeUnavailableResponse } from "@/lib/api-runtime";
import { getDemoAppointments, getDemoDashboardData, getDemoProfile } from "@/lib/demo-store";
import { isDemoMode, resolveAuthMode } from "@/lib/env";
import { prisma } from "@/lib/prisma";
import { serializeKneeRecord, serializeNursingRecord, type KneeDataPoint } from "@/lib/rehab";
import { getDataAccessContext } from "@/lib/server-access";

function attachment(data: object) {
  return NextResponse.json({
    schemaVersion: "tka-personal-data-export/v1",
    exportedAt: new Date().toISOString(),
    ...data,
  }, {
    headers: {
      "Content-Disposition": 'attachment; filename="tka-personal-data.json"',
      "Cache-Control": "no-store",
    },
  });
}

export async function GET() {
  const unavailable = runtimeUnavailableResponse();
  if (unavailable) return unavailable;
  const access = await getDataAccessContext({ requireDemoLogin: true });
  if (!access) return NextResponse.json({ error: "请先登录。" }, { status: 401 });

  const { userId, role } = access;
  const identity = { id: userId, role, email: null, termsVersion: null, termsAcceptedAt: null };
  if (isDemoMode()) {
    const profile = getDemoProfile(role);
    const dashboard = getDemoDashboardData();
    const patients = dashboard.patients.filter(p => role === "nurse" || p.id === profile?.patientId);
    const ids = new Set(patients.map(p => p.id));
    const authorized = (item: { patientId?: string | null }) => !!item.patientId && ids.has(item.patientId);
    return attachment({
      mode: "demo", profile, account: { ...identity, id: profile?.userId ?? userId }, patients,
      records: dashboard.records.filter(authorized),
      nursingRecords: dashboard.nursingRecords.filter(authorized),
      appointments: getDemoAppointments().filter(authorized),
    });
  }

  const data = await prisma.$transaction(async tx => {
    const account = resolveAuthMode() === "local" ? await tx.authAccount.findUnique({
      where: { id: userId },
      select: { email: true, status: true, createdAt: true, verifiedAt: true, termsVersion: true, termsAcceptedAt: true },
    }) : null;
    if (account && account.status !== "ACTIVE") return null;
    const profile = await tx.profile.findUnique({ where: { userId } });
    // Recheck ownership in the same snapshot as the exported records.
    const patients = await tx.patient.findMany({
      where: {
        id: { in: accessiblePatientIds(access) ?? [] },
        ...(role === "nurse" ? { primaryNurseUserId: userId } : { profiles: { some: { userId, role: "patient" } } }),
      },
    });
    const ids = patients.map(p => p.id);
    const where = { patientId: { in: ids } };
    // Use the dashboard's session ownership checks without its display limits.
    const history = ids.length ? await tx.$queryRaw<{ point: KneeDataPoint }[]>(Prisma.sql`
      SELECT summary->'historyPoint' AS point FROM sensor_sessions
      WHERE patient_id IN (${Prisma.join(ids)}) AND status = 'COMPLETED' AND source = 'HARDWARE'
        AND summary->'historyPoint'->>'patientId' = patient_id
        AND summary->'historyPoint'->>'id' = 'training:' || id
    `) : [];
    const records = (await tx.kneeDataRecord.findMany({ where })).map(serializeKneeRecord);
    for (const { point } of history) {
      records.push(serializeKneeRecord({ ...point, recordedAt: new Date(point.recordedAt) }));
    }
    return {
      mode: "production",
      profile: profile && { ...profile, role },
      account: account ? {
        id: userId, role, email: account.email, status: account.status,
        createdAt: account.createdAt, verifiedAt: account.verifiedAt,
        termsVersion: account.termsVersion, termsAcceptedAt: account.termsAcceptedAt,
      } : identity,
      patients,
      records,
      nursingRecords: (await tx.nursingRecord.findMany({ where })).map(serializeNursingRecord),
      appointments: await tx.appointment.findMany({ where }),
    };
  }, { isolationLevel: "RepeatableRead" });
  return data ? attachment(data) : NextResponse.json({ error: "请重新登录。" }, { status: 401 });
}

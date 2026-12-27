import type { Prisma } from "@prisma/client";
import { safetyCheckinSchema } from "./clinical-safety";
import { getDemoDashboardData, listDemoCheckins } from "./demo-store";
import { isDemoMode } from "./env";
import { prisma } from "./prisma";
import { evaluateTcmProtocol, tcmCheckinPayloadSchema, type TcmItem } from "./tcm-protocol";

const orderBy = [{ recordedAt: "desc" as const }, { id: "desc" as const }];

// Call only after checking access to patientId. Never return the raw wound photo.
export async function currentTcmProtocol(patientId: string, db: Prisma.TransactionClient = prisma) {
  const now = new Date();
  const demo = isDemoMode() ? getDemoDashboardData([patientId]) : null;
  const patient = demo ? demo.patients.find(p => p.id === patientId) : await db.patient.findUnique({
    where: { id: patientId },
    select: { name: true, surgeryDate: true, pastMedicalHistory: true },
  });
  if (!patient) return null;
  const [safety, latestRecord] = demo ? [
    listDemoCheckins(patientId, "SAFETY_CHECKIN", 1)[0],
    demo.records.filter(r => r.patientId === patientId && Date.parse(r.recordedAt) <= now.getTime())
      .sort((a,b) => Date.parse(b.recordedAt) - Date.parse(a.recordedAt))[0],
  ] as const : await Promise.all([
    db.clinicalCheckin.findFirst({
      where: { patientId, kind: "SAFETY_CHECKIN" }, orderBy, select: { payload: true, recordedAt: true },
    }),
    db.kneeDataRecord.findFirst({
      where: { patientId, recordedAt: { lte: now } }, orderBy,
      select: { flexionAngle: true, extensionAngle: true, painScore: true, source: true },
    }),
  ]);
  const parsed = safetyCheckinSchema.safeParse(safety?.payload);
  return {
    patientId, name: patient.name, demo: !!demo, simulated: latestRecord?.source === "DEMO",
    screenedAt: safety && parsed.success ? new Date(safety.recordedAt).toISOString() : null,
    ...evaluateTcmProtocol({ ...patient, latestSafetyCheckin: parsed.data, latestRecord, now }),
  };
}

export async function loadTcmState(patientId: string) {
  const protocol = await currentTcmProtocol(patientId);
  if (!protocol) return null;
  const where = { patientId, kind: "TCM_CHECKIN" as const };
  const rows = isDemoMode() ? listDemoCheckins(patientId, where.kind, Number.MAX_SAFE_INTEGER)
    : (await Promise.all((["BOOKMARKED", "COMPLETED"] as const).map(action =>
      prisma.clinicalCheckin.findMany({
        where: { ...where, payload: { path: ["action"], equals: action } },
        select: { payload: true, recordedAt: true }, orderBy, take: action === "COMPLETED" ? 30 : undefined,
      })))).flat();
  const bookmarks = new Set<TcmItem>();
  const completed: { itemId: TcmItem; recordedAt: string }[] = [];
  for (const row of rows) {
    const { data } = tcmCheckinPayloadSchema.safeParse(row.payload);
    if (!data) continue;
    if (data.action === "BOOKMARKED") bookmarks.add(data.itemId);
    else if (completed.length < 30) completed.push({ itemId: data.itemId, recordedAt: new Date(row.recordedAt).toISOString() });
  }
  return { ...protocol, bookmarks: [...bookmarks], completed };
}

export type TcmState = NonNullable<Awaited<ReturnType<typeof loadTcmState>>>;

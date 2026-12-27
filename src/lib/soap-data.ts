import { canAccessPatient } from "./access-control";
import type { SafetyRecord } from "./clinical-safety";
import { getDashboardData } from "./data";
import { getDemoProfile, listDemoCheckins } from "./demo-store";
import { isDemoMode } from "./env";
import type { KoosJrRecord } from "./koos-jr";
import { prisma } from "./prisma";
import { serializeKneeRecord, serializeNursingRecord } from "./rehab";
import { rehabPrescriptionPayloadSchema } from "./rehab-coach";
import { getDataAccessContext } from "./server-access";
import { buildDataDrivenSoapDraft } from "./soap-synthesis";

async function checkins(patientId: string, kind: "KOOS_JR" | "SAFETY_CHECKIN" | "REHAB_PRESCRIPTION", take?: number) {
  if (isDemoMode()) return listDemoCheckins(patientId, kind, take ?? Number.MAX_SAFE_INTEGER);
  const rows = await prisma.clinicalCheckin.findMany({
    where: { patientId, kind }, orderBy: [{ recordedAt: "desc" }, { id: "desc" }], take,
  });
  return rows.map(row => ({ ...row, recordedAt: row.recordedAt.toISOString(), createdAt: row.createdAt.toISOString(),
    nurseReviewedAt: row.nurseReviewedAt?.toISOString() ?? null }));
}

export async function loadSoapData(id: string, summary = false) {
  const access = await getDataAccessContext({ requireDemoLogin: true });
  if (!access || !canAccessPatient(access, id)) return null;
  if (access.role === "family" && (!summary || (isDemoMode() && getDemoProfile("family")?.patientId !== id))) return null;
  const dashboard = await getDashboardData(id);
  const patient = dashboard.patients.find(row => row.id === id);
  if (!patient) return null;
  const [safety, scores, rx, manual, notes] = await Promise.all([
    checkins(id, "SAFETY_CHECKIN", 1),
    checkins(id, "KOOS_JR", summary ? undefined : 2),
    summary ? checkins(id, "REHAB_PRESCRIPTION", 1) : [],
    isDemoMode() ? null : prisma.kneeDataRecord.findFirst({
      where: { patientId: id, source: "MANUAL", painScore: { not: null }, recordedAt: { lte: new Date() } },
      orderBy: { recordedAt: "desc" },
    }),
    !summary || isDemoMode() ? dashboard.nursingRecords : prisma.nursingRecord.findMany({
      where: { patientId: id, notes: { startsWith: '{"kind":"SOAP",' } },
      orderBy: { createdAt: "desc" }, take: 5,
    }).then(rows => rows.map(serializeNursingRecord)),
  ]);
  const records = dashboard.records.filter(row => row.source !== "DEMO" && Date.parse(row.recordedAt) <= Date.now());
  const safetyCheckin = safety[0] as SafetyRecord | undefined;
  const koosJr = scores as KoosJrRecord[];
  const draft = buildDataDrivenSoapDraft({ patient, records: manual ? [...records, serializeKneeRecord(manual)] : records,
    safetyCheckin, koosJr, latestAnalysis: dashboard.aiAnalyses[0] });
  return {
    role: access.role, patient, records, safetyCheckin, koosJr, draft,
    prescription: rx[0] && rehabPrescriptionPayloadSchema.parse(rx[0].payload),
    notes: notes.filter(row => row.soap).sort((a,b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)).slice(0, 5),
  };
}

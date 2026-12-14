import { Prisma } from "@prisma/client";

// Limit inside each patient's indexed lookup so one busy patient cannot evict another.
export function dashboardReportsQuery(patientIds?: string[]) {
  const scope = patientIds === undefined ? Prisma.empty
    : patientIds.length ? Prisma.sql`WHERE id IN (${Prisma.join(patientIds)})`
    : Prisma.sql`WHERE FALSE`;
  return Prisma.sql`
    SELECT a.id, a.patient_id AS "patientId", a.patient_name AS "patientName",
           a.session_id AS "sessionId", a.flexion_angle AS "flexionAngle",
           a.activity_frequency AS "activityFrequency", a.activity_duration AS "activityDuration",
           a.pain_score AS "painScore", a.provider, a.report, a.recommendation,
           a.created_at AS "createdAt"
    FROM (SELECT id FROM patients ${scope}) p
    CROSS JOIN LATERAL (
      SELECT * FROM ai_analyses WHERE patient_id = p.id
      ORDER BY created_at DESC, id DESC LIMIT 2
    ) a
    ORDER BY a.created_at DESC, a.id DESC`;
}

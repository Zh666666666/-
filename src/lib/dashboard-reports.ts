import { Prisma } from "@prisma/client";

// Limit inside each patient's indexed lookup so one busy patient cannot evict another.
function patientScope(patientIds?: string[]) {
  return patientIds === undefined ? Prisma.empty
    : patientIds.length ? Prisma.sql`WHERE id IN (${Prisma.join(patientIds)})`
    : Prisma.sql`WHERE FALSE`;
}

export function dashboardHistoryQuery(patientIds?: string[]) {
  return Prisma.sql`
    SELECT h.point
    FROM (SELECT id FROM patients ${patientScope(patientIds)}) p
    CROSS JOIN LATERAL (
      SELECT summary->'historyPoint' AS point
      FROM sensor_sessions
      WHERE patient_id = p.id AND status = 'COMPLETED' AND source = 'HARDWARE'
        AND started_at >= NOW() - INTERVAL '15 days'
        AND summary->'historyPoint'->>'patientId' = p.id
        AND summary->'historyPoint'->>'id' = 'training:' || id
      ORDER BY started_at DESC, id DESC LIMIT 24
    ) h`;
}

export function dashboardReportsQuery(patientIds?: string[]) {
  const scope = patientScope(patientIds);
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

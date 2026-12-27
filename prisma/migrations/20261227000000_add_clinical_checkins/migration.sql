CREATE TYPE "ClinicalCheckinKind" AS ENUM ('SAFETY_CHECKIN', 'KOOS_JR', 'TCM_CHECKIN', 'REHAB_PRESCRIPTION');

CREATE TABLE "clinical_checkins" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "patient_id" TEXT NOT NULL REFERENCES "patients"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    "kind" "ClinicalCheckinKind" NOT NULL,
    "recorded_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "risk_level" "RiskLevel" NOT NULL DEFAULT 'LOW',
    "score" DOUBLE PRECISION,
    "payload" JSONB NOT NULL,
    "summary" TEXT NOT NULL,
    "nurse_reviewed_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX "clinical_checkins_patient_id_kind_recorded_at_idx"
    ON "clinical_checkins"("patient_id", "kind", "recorded_at");

ALTER TABLE "clinical_checkins" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON "clinical_checkins" FROM PUBLIC;
DO $$
DECLARE client_role text;
BEGIN
    FOR client_role IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon', 'authenticated') LOOP
        EXECUTE format('REVOKE ALL ON "clinical_checkins" FROM %I', client_role);
    END LOOP;
END $$;

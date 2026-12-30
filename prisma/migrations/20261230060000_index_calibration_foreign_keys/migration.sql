-- Cover nullable foreign keys on calibration_records for session/device joins and SET NULL cascades.
CREATE INDEX IF NOT EXISTS "calibration_records_session_id_idx" ON "calibration_records"("session_id");
CREATE INDEX IF NOT EXISTS "calibration_records_thigh_device_id_idx" ON "calibration_records"("thigh_device_id");
CREATE INDEX IF NOT EXISTS "calibration_records_shank_device_id_idx" ON "calibration_records"("shank_device_id");

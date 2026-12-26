ALTER TABLE "knee_data_records"
    ALTER COLUMN "activity_frequency" DROP NOT NULL,
    ALTER COLUMN "activity_frequency" DROP DEFAULT,
    ALTER COLUMN "activity_duration" DROP NOT NULL,
    ALTER COLUMN "activity_duration" DROP DEFAULT,
    ALTER COLUMN "pain_score" DROP NOT NULL,
    ALTER COLUMN "pain_score" DROP DEFAULT,
    ALTER COLUMN "signal_strength" DROP NOT NULL,
    ALTER COLUMN "signal_strength" DROP DEFAULT;

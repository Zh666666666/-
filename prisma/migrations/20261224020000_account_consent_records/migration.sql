ALTER TABLE "auth_accounts"
  ADD COLUMN "terms_version" TEXT,
  ADD COLUMN "terms_accepted_at" TIMESTAMP(3);

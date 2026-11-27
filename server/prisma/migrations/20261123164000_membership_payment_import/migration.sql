ALTER TYPE "MigrationEntityType" ADD VALUE 'MEMBERSHIPS';

ALTER TABLE "memberships"
  ADD COLUMN "legacy_code" TEXT;
CREATE UNIQUE INDEX "memberships_member_id_legacy_code_key"
  ON "memberships"("member_id", "legacy_code");

ALTER TABLE "payments"
  ADD COLUMN "is_historical_import" BOOLEAN NOT NULL DEFAULT false;

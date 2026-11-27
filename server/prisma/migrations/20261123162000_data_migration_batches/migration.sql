CREATE TYPE "MigrationEntityType" AS ENUM ('MEMBERS');
CREATE TYPE "MigrationBatchStatus" AS ENUM (
  'DRAFT',
  'VALIDATED',
  'READY',
  'EXECUTED',
  'FAILED',
  'ROLLED_BACK'
);
CREATE TYPE "MigrationRowStatus" AS ENUM (
  'PENDING',
  'VALID',
  'ERROR',
  'DUPLICATE',
  'EXECUTED'
);

CREATE TABLE "migration_batches" (
  "id" SERIAL NOT NULL,
  "gym_id" INTEGER NOT NULL,
  "created_by_account_id" INTEGER NOT NULL,
  "entity_type" "MigrationEntityType" NOT NULL,
  "source_name" TEXT NOT NULL,
  "status" "MigrationBatchStatus" NOT NULL DEFAULT 'DRAFT',
  "total_rows" INTEGER NOT NULL DEFAULT 0,
  "valid_rows" INTEGER NOT NULL DEFAULT 0,
  "error_rows" INTEGER NOT NULL DEFAULT 0,
  "duplicate_rows" INTEGER NOT NULL DEFAULT 0,
  "executed_rows" INTEGER NOT NULL DEFAULT 0,
  "created_entity_ids" JSONB NOT NULL DEFAULT '[]'::jsonb,
  "summary" JSONB NOT NULL DEFAULT '{}'::jsonb,
  "executed_at" TIMESTAMP(3),
  "rolled_back_at" TIMESTAMP(3),
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "migration_batches_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "migration_batches_source_name_check"
    CHECK (length(trim("source_name")) BETWEEN 1 AND 255)
);

CREATE TABLE "migration_rows" (
  "id" SERIAL NOT NULL,
  "batch_id" INTEGER NOT NULL,
  "row_number" INTEGER NOT NULL,
  "source_code" TEXT,
  "raw_data" JSONB NOT NULL,
  "normalized" JSONB NOT NULL DEFAULT '{}'::jsonb,
  "status" "MigrationRowStatus" NOT NULL DEFAULT 'PENDING',
  "errors" JSONB NOT NULL DEFAULT '[]'::jsonb,
  "entity_id" INTEGER,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "migration_rows_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "migration_batches_gym_created_at_idx"
  ON "migration_batches"("gym_id", "created_at");
CREATE INDEX "migration_batches_gym_status_idx"
  ON "migration_batches"("gym_id", "status");
CREATE UNIQUE INDEX "migration_rows_batch_row_key"
  ON "migration_rows"("batch_id", "row_number");
CREATE INDEX "migration_rows_batch_status_idx"
  ON "migration_rows"("batch_id", "status");

ALTER TABLE "migration_batches"
  ADD CONSTRAINT "migration_batches_gym_id_fkey"
  FOREIGN KEY ("gym_id") REFERENCES "gyms"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "migration_batches"
  ADD CONSTRAINT "migration_batches_created_by_account_id_fkey"
  FOREIGN KEY ("created_by_account_id") REFERENCES "accounts"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "migration_rows"
  ADD CONSTRAINT "migration_rows_batch_id_fkey"
  FOREIGN KEY ("batch_id") REFERENCES "migration_batches"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

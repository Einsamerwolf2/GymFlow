-- Add account roles and persisted idempotency support.
ALTER TYPE "Role" ADD VALUE 'SUPER_ADMIN' BEFORE 'ADMIN';
CREATE TYPE "IdempotencyStatus" AS ENUM ('PENDING', 'COMPLETED');

CREATE TABLE "gyms" (
    "id" SERIAL NOT NULL,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "gyms_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "gyms_slug_key" ON "gyms"("slug");
INSERT INTO "gyms" ("name", "slug") VALUES ('GymFlow', 'gymflow');

ALTER TABLE "accounts" ALTER COLUMN "password" DROP NOT NULL;
ALTER TABLE "accounts"
    ADD COLUMN "gym_id" INTEGER,
    ADD COLUMN "pin_hash" TEXT,
    ADD COLUMN "is_active" BOOLEAN NOT NULL DEFAULT true,
    ADD COLUMN "failed_login_attempts" INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN "locked_until" TIMESTAMP(3);

ALTER TABLE "goers" ADD COLUMN "gym_id" INTEGER;
ALTER TABLE "promos" ADD COLUMN "gym_id" INTEGER;

UPDATE "accounts" SET "gym_id" = (SELECT "id" FROM "gyms" WHERE "slug" = 'gymflow');
UPDATE "goers" SET "gym_id" = (SELECT "id" FROM "gyms" WHERE "slug" = 'gymflow');
UPDATE "promos" SET "gym_id" = (SELECT "id" FROM "gyms" WHERE "slug" = 'gymflow');

ALTER TABLE "accounts" ALTER COLUMN "gym_id" SET NOT NULL;
ALTER TABLE "goers" ALTER COLUMN "gym_id" SET NOT NULL;
ALTER TABLE "promos" ALTER COLUMN "gym_id" SET NOT NULL;

CREATE INDEX "accounts_gym_id_role_idx" ON "accounts"("gym_id", "role");
CREATE INDEX "goers_gym_id_name_idx" ON "goers"("gym_id", "name");
CREATE INDEX "promos_gym_id_is_active_idx" ON "promos"("gym_id", "is_active");

ALTER TABLE "accounts"
    ADD CONSTRAINT "accounts_gym_id_fkey"
    FOREIGN KEY ("gym_id") REFERENCES "gyms"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "goers"
    ADD CONSTRAINT "goers_gym_id_fkey"
    FOREIGN KEY ("gym_id") REFERENCES "gyms"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "promos"
    ADD CONSTRAINT "promos_gym_id_fkey"
    FOREIGN KEY ("gym_id") REFERENCES "gyms"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "idempotency_records" (
    "id" SERIAL NOT NULL,
    "gym_id" INTEGER NOT NULL,
    "account_id" INTEGER NOT NULL,
    "key" TEXT NOT NULL,
    "operation" TEXT NOT NULL,
    "request_hash" TEXT NOT NULL,
    "status" "IdempotencyStatus" NOT NULL DEFAULT 'PENDING',
    "status_code" INTEGER,
    "response" JSONB,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "idempotency_records_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "idempotency_records_gym_id_account_id_key_key"
    ON "idempotency_records"("gym_id", "account_id", "key");
CREATE INDEX "idempotency_records_expires_at_idx"
    ON "idempotency_records"("expires_at");

ALTER TABLE "idempotency_records"
    ADD CONSTRAINT "idempotency_records_gym_id_fkey"
    FOREIGN KEY ("gym_id") REFERENCES "gyms"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "idempotency_records"
    ADD CONSTRAINT "idempotency_records_account_id_fkey"
    FOREIGN KEY ("account_id") REFERENCES "accounts"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;

-- A member cannot have two simultaneous open visits, even under concurrent check-in requests.
CREATE UNIQUE INDEX "attendances_one_open_visit_per_goer_key"
    ON "attendances"("goer_id")
    WHERE "check_out" IS NULL;

ALTER TABLE "accounts"
    ADD CONSTRAINT "accounts_credentials_check"
    CHECK ("password" IS NOT NULL OR "pin_hash" IS NOT NULL);

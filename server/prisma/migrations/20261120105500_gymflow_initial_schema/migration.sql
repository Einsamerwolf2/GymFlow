-- CreateEnum
CREATE TYPE "Gender" AS ENUM ('MALE', 'FEMALE');
CREATE TYPE "Role" AS ENUM ('ADMIN', 'RECEPTIONIST', 'TRAINER', 'MANAGER');
CREATE TYPE "MembershipStatus" AS ENUM ('ACTIVE', 'EXPIRED', 'CANCELLED', 'SUSPENDED');
CREATE TYPE "PaymentStatus" AS ENUM ('PENDING', 'PAID', 'FAILED', 'REFUNDED', 'CANCELLED');
CREATE TYPE "PaymentMethod" AS ENUM ('CASH', 'POS', 'MPESA', 'EMOLA', 'BANK_TRANSFER');
CREATE TYPE "PromoScope" AS ENUM ('REGULAR', 'PASSENGER', 'STUDENT');

-- CreateTable
CREATE TABLE "accounts" (
    "id" SERIAL NOT NULL,
    "username" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "password" TEXT NOT NULL,
    "role" "Role" NOT NULL DEFAULT 'RECEPTIONIST',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "accounts_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "goers" (
    "id" SERIAL NOT NULL,
    "name" TEXT NOT NULL,
    "email" TEXT,
    "phone" TEXT,
    "gender" "Gender" NOT NULL,
    "birth_date" TIMESTAMP(3),
    "address" TEXT,
    "emergency_contact" TEXT,
    "emergency_phone" TEXT,
    "profile_image" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "goers_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "members" (
    "id" SERIAL NOT NULL,
    "goer_id" INTEGER NOT NULL,
    "account_id" INTEGER NOT NULL,
    "member_code" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "members_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "memberships" (
    "id" SERIAL NOT NULL,
    "member_id" INTEGER NOT NULL,
    "months" INTEGER NOT NULL,
    "price" DECIMAL(10,2) NOT NULL,
    "start_date" TIMESTAMP(3) NOT NULL,
    "end_date" TIMESTAMP(3) NOT NULL,
    "status" "MembershipStatus" NOT NULL DEFAULT 'ACTIVE',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "memberships_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "promos" (
    "id" SERIAL NOT NULL,
    "title" TEXT NOT NULL,
    "discount" INTEGER NOT NULL,
    "start_date" TIMESTAMP(3) NOT NULL,
    "end_date" TIMESTAMP(3) NOT NULL,
    "scope" "PromoScope"[] DEFAULT ARRAY[]::"PromoScope"[],
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "promos_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "payments" (
    "id" SERIAL NOT NULL,
    "member_id" INTEGER NOT NULL,
    "membership_id" INTEGER,
    "promo_id" INTEGER,
    "amount" DECIMAL(10,2) NOT NULL,
    "method" "PaymentMethod" NOT NULL,
    "status" "PaymentStatus" NOT NULL DEFAULT 'PAID',
    "paid_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "receipt_number" TEXT,
    "reference" TEXT,
    "notes" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "payments_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "attendances" (
    "id" SERIAL NOT NULL,
    "goer_id" INTEGER NOT NULL,
    "check_in" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "check_out" TIMESTAMP(3),
    "duration_minutes" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "attendances_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "body_measurements" (
    "id" SERIAL NOT NULL,
    "goer_id" INTEGER NOT NULL,
    "weight" DECIMAL(5,2),
    "height" DECIMAL(5,2),
    "chest" DECIMAL(5,2),
    "waist" DECIMAL(5,2),
    "left_arm" DECIMAL(5,2),
    "right_arm" DECIMAL(5,2),
    "left_thigh" DECIMAL(5,2),
    "right_thigh" DECIMAL(5,2),
    "body_fat" DECIMAL(5,2),
    "recorded_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "body_measurements_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "workout_plans" (
    "id" SERIAL NOT NULL,
    "goer_id" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "workout_plans_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "exercises" (
    "id" SERIAL NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "exercises_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "workout_exercises" (
    "id" SERIAL NOT NULL,
    "workout_id" INTEGER NOT NULL,
    "exercise_id" INTEGER NOT NULL,
    "position" INTEGER NOT NULL DEFAULT 0,
    "sets" INTEGER,
    "reps" INTEGER,
    "rest_seconds" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "workout_exercises_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "accounts_username_key" ON "accounts"("username");
CREATE UNIQUE INDEX "accounts_email_key" ON "accounts"("email");
CREATE UNIQUE INDEX "goers_email_key" ON "goers"("email");
CREATE INDEX "goers_name_idx" ON "goers"("name");
CREATE UNIQUE INDEX "members_goer_id_key" ON "members"("goer_id");
CREATE UNIQUE INDEX "members_member_code_key" ON "members"("member_code");
CREATE INDEX "members_account_id_idx" ON "members"("account_id");
CREATE INDEX "memberships_member_id_idx" ON "memberships"("member_id");
CREATE INDEX "memberships_status_idx" ON "memberships"("status");
CREATE INDEX "promos_start_date_end_date_idx" ON "promos"("start_date", "end_date");
CREATE INDEX "promos_is_active_idx" ON "promos"("is_active");
CREATE INDEX "payments_member_id_idx" ON "payments"("member_id");
CREATE INDEX "payments_membership_id_idx" ON "payments"("membership_id");
CREATE INDEX "payments_promo_id_idx" ON "payments"("promo_id");
CREATE INDEX "payments_status_idx" ON "payments"("status");
CREATE INDEX "attendances_goer_id_idx" ON "attendances"("goer_id");
CREATE INDEX "attendances_check_in_idx" ON "attendances"("check_in");
CREATE INDEX "body_measurements_goer_id_recorded_at_idx" ON "body_measurements"("goer_id", "recorded_at");
CREATE INDEX "workout_plans_goer_id_idx" ON "workout_plans"("goer_id");
CREATE UNIQUE INDEX "exercises_name_key" ON "exercises"("name");
CREATE UNIQUE INDEX "workout_exercises_workout_id_position_key" ON "workout_exercises"("workout_id", "position");
CREATE INDEX "workout_exercises_exercise_id_idx" ON "workout_exercises"("exercise_id");

-- AddCheckConstraint
ALTER TABLE "memberships" ADD CONSTRAINT "memberships_months_check" CHECK ("months" > 0);
ALTER TABLE "memberships" ADD CONSTRAINT "memberships_price_check" CHECK ("price" > 0);
ALTER TABLE "memberships" ADD CONSTRAINT "memberships_date_range_check" CHECK ("start_date" <= "end_date");
ALTER TABLE "promos" ADD CONSTRAINT "promos_discount_check" CHECK ("discount" BETWEEN 1 AND 100);
ALTER TABLE "promos" ADD CONSTRAINT "promos_dates_check" CHECK ("start_date" <= "end_date");
ALTER TABLE "payments" ADD CONSTRAINT "payments_amount_check" CHECK ("amount" > 0);
ALTER TABLE "attendances" ADD CONSTRAINT "attendances_check_out_check" CHECK ("check_out" IS NULL OR "check_out" >= "check_in");
ALTER TABLE "attendances" ADD CONSTRAINT "attendances_duration_minutes_check" CHECK ("duration_minutes" IS NULL OR "duration_minutes" >= 0);
ALTER TABLE "workout_exercises" ADD CONSTRAINT "workout_exercises_position_check" CHECK ("position" >= 0);
ALTER TABLE "workout_exercises" ADD CONSTRAINT "workout_exercises_sets_check" CHECK ("sets" IS NULL OR "sets" > 0);
ALTER TABLE "workout_exercises" ADD CONSTRAINT "workout_exercises_reps_check" CHECK ("reps" IS NULL OR "reps" > 0);
ALTER TABLE "workout_exercises" ADD CONSTRAINT "workout_exercises_rest_seconds_check" CHECK ("rest_seconds" IS NULL OR "rest_seconds" >= 0);

-- AddForeignKey
ALTER TABLE "members" ADD CONSTRAINT "members_goer_id_fkey" FOREIGN KEY ("goer_id") REFERENCES "goers"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "members" ADD CONSTRAINT "members_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "memberships" ADD CONSTRAINT "memberships_member_id_fkey" FOREIGN KEY ("member_id") REFERENCES "members"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "payments" ADD CONSTRAINT "payments_member_id_fkey" FOREIGN KEY ("member_id") REFERENCES "members"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "payments" ADD CONSTRAINT "payments_membership_id_fkey" FOREIGN KEY ("membership_id") REFERENCES "memberships"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "payments" ADD CONSTRAINT "payments_promo_id_fkey" FOREIGN KEY ("promo_id") REFERENCES "promos"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "attendances" ADD CONSTRAINT "attendances_goer_id_fkey" FOREIGN KEY ("goer_id") REFERENCES "goers"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "body_measurements" ADD CONSTRAINT "body_measurements_goer_id_fkey" FOREIGN KEY ("goer_id") REFERENCES "goers"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "workout_plans" ADD CONSTRAINT "workout_plans_goer_id_fkey" FOREIGN KEY ("goer_id") REFERENCES "goers"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "workout_exercises" ADD CONSTRAINT "workout_exercises_workout_id_fkey" FOREIGN KEY ("workout_id") REFERENCES "workout_plans"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "workout_exercises" ADD CONSTRAINT "workout_exercises_exercise_id_fkey" FOREIGN KEY ("exercise_id") REFERENCES "exercises"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

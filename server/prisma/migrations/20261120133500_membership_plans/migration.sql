CREATE TABLE "membership_plans" (
    "id" SERIAL NOT NULL,
    "gym_id" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "months" INTEGER NOT NULL,
    "price" DECIMAL(10,2) NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "membership_plans_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "membership_plans_months_check" CHECK ("months" > 0),
    CONSTRAINT "membership_plans_price_check" CHECK ("price" > 0)
);

ALTER TABLE "memberships"
    ADD COLUMN "plan_id" INTEGER,
    ADD COLUMN "plan_name" TEXT;

CREATE UNIQUE INDEX "membership_plans_gym_id_name_key"
    ON "membership_plans"("gym_id", "name");
CREATE INDEX "membership_plans_gym_id_is_active_idx"
    ON "membership_plans"("gym_id", "is_active");
CREATE INDEX "memberships_plan_id_idx"
    ON "memberships"("plan_id");

ALTER TABLE "membership_plans"
    ADD CONSTRAINT "membership_plans_gym_id_fkey"
    FOREIGN KEY ("gym_id") REFERENCES "gyms"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "memberships"
    ADD CONSTRAINT "memberships_plan_id_fkey"
    FOREIGN KEY ("plan_id") REFERENCES "membership_plans"("id")
    ON DELETE SET NULL ON UPDATE CASCADE;

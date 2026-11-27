CREATE TABLE "audit_logs" (
    "id" SERIAL NOT NULL,
    "gym_id" INTEGER NOT NULL,
    "actor_account_id" INTEGER,
    "action" TEXT NOT NULL,
    "entity_type" TEXT NOT NULL,
    "entity_id" INTEGER,
    "metadata" JSONB,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "audit_logs_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "audit_logs_gym_id_created_at_idx"
    ON "audit_logs"("gym_id", "created_at");
CREATE INDEX "audit_logs_entity_type_entity_id_idx"
    ON "audit_logs"("entity_type", "entity_id");

ALTER TABLE "audit_logs"
    ADD CONSTRAINT "audit_logs_gym_id_fkey"
    FOREIGN KEY ("gym_id") REFERENCES "gyms"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "audit_logs"
    ADD CONSTRAINT "audit_logs_actor_account_id_fkey"
    FOREIGN KEY ("actor_account_id") REFERENCES "accounts"("id")
    ON DELETE SET NULL ON UPDATE CASCADE;

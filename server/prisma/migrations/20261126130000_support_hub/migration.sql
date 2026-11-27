CREATE TABLE "support_sources" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "name" TEXT NOT NULL,
    "key_hash" CHAR(64) NOT NULL,
    "revoked_at" TIMESTAMP(3),
    "last_seen_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "support_sources_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "support_requests"
    ADD COLUMN "source_id" UUID,
    ADD COLUMN "source_ticket_number" TEXT,
    ADD COLUMN "source_gym_name" TEXT,
    ADD COLUMN "hub_synced_at" TIMESTAMP(3);
ALTER TABLE "support_requests"
    ADD CONSTRAINT "support_requests_source_id_fkey"
    FOREIGN KEY ("source_id") REFERENCES "support_sources"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE UNIQUE INDEX "support_requests_source_id_source_ticket_number_key"
    ON "support_requests"("source_id", "source_ticket_number");
CREATE INDEX "support_requests_hub_synced_at_source_id_idx"
    ON "support_requests"("hub_synced_at", "source_id");

ALTER TABLE public.support_sources ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.support_sources FORCE ROW LEVEL SECURITY;

-- Only the Super Admin manages sources; an ingest call may read and touch its own source.
CREATE POLICY support_sources_read_policy ON public.support_sources
  FOR SELECT
  USING (
    public.gymflow_is_super_admin()
    OR id::text = NULLIF(current_setting('gymflow.hub_source_id', true), '')
  );
CREATE POLICY support_sources_insert_policy ON public.support_sources
  FOR INSERT
  WITH CHECK (public.gymflow_is_super_admin());
CREATE POLICY support_sources_update_policy ON public.support_sources
  FOR UPDATE
  USING (
    public.gymflow_is_super_admin()
    OR id::text = NULLIF(current_setting('gymflow.hub_source_id', true), '')
  )
  WITH CHECK (
    public.gymflow_is_super_admin()
    OR id::text = NULLIF(current_setting('gymflow.hub_source_id', true), '')
  );

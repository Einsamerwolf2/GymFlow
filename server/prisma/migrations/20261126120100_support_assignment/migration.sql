CREATE TYPE "SupportEventType" AS ENUM ('STATUS_CHANGED', 'ASSIGNED');

ALTER TABLE "support_requests" ADD COLUMN "assigned_to_account_id" INTEGER;
ALTER TABLE "support_requests"
    ADD CONSTRAINT "support_requests_assigned_to_account_id_fkey"
    FOREIGN KEY ("assigned_to_account_id") REFERENCES "accounts"("id")
    ON DELETE SET NULL ON UPDATE CASCADE;
CREATE INDEX "support_requests_assigned_to_account_id_status_idx"
    ON "support_requests"("assigned_to_account_id", "status");

CREATE TABLE "support_request_events" (
    "id" SERIAL NOT NULL,
    "request_id" INTEGER NOT NULL,
    "actor_account_id" INTEGER,
    "type" "SupportEventType" NOT NULL,
    "from_value" TEXT,
    "to_value" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "support_request_events_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "support_request_events_request_id_created_at_idx"
    ON "support_request_events"("request_id", "created_at");
ALTER TABLE "support_request_events"
    ADD CONSTRAINT "support_request_events_request_id_fkey"
    FOREIGN KEY ("request_id") REFERENCES "support_requests"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "support_request_events"
    ADD CONSTRAINT "support_request_events_actor_account_id_fkey"
    FOREIGN KEY ("actor_account_id") REFERENCES "accounts"("id")
    ON DELETE SET NULL ON UPDATE CASCADE;

-- Support staff (Super Admin and support agents) can work the support inbox.
CREATE OR REPLACE FUNCTION public.gymflow_can_manage_support()
RETURNS BOOLEAN
LANGUAGE SQL
STABLE
AS $$
  SELECT public.gymflow_current_role() IN ('SUPER_ADMIN', 'SUPPORT_AGENT')
$$;

DROP POLICY support_requests_read_policy ON public.support_requests;
DROP POLICY support_requests_update_policy ON public.support_requests;
DROP POLICY support_messages_super_admin_policy ON public.support_messages;
DROP POLICY support_reply_templates_super_admin_policy
  ON public.support_reply_templates;

CREATE POLICY support_requests_read_policy ON public.support_requests
  FOR SELECT
  USING (
    public.gymflow_can_manage_support()
    OR (
      gym_id IS NOT NULL
      AND gym_id = public.gymflow_current_gym_id()
    )
    OR submission_key = NULLIF(current_setting('gymflow.support_key', true), '')
  );
CREATE POLICY support_requests_update_policy ON public.support_requests
  FOR UPDATE
  USING (public.gymflow_can_manage_support())
  WITH CHECK (public.gymflow_can_manage_support());

CREATE POLICY support_messages_support_policy ON public.support_messages
  USING (public.gymflow_can_manage_support())
  WITH CHECK (public.gymflow_can_manage_support());
CREATE POLICY support_reply_templates_support_policy
  ON public.support_reply_templates
  USING (public.gymflow_can_manage_support())
  WITH CHECK (public.gymflow_can_manage_support());

ALTER TABLE public.support_request_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.support_request_events FORCE ROW LEVEL SECURITY;
CREATE POLICY support_request_events_support_policy
  ON public.support_request_events
  USING (public.gymflow_can_manage_support())
  WITH CHECK (public.gymflow_can_manage_support());

-- Agents only see gym names to identify who sent a request.
CREATE POLICY gyms_support_agent_read_policy ON public.gyms
  FOR SELECT
  USING (public.gymflow_current_role() = 'SUPPORT_AGENT');

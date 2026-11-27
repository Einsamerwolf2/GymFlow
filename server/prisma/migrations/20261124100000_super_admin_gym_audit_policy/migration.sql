DROP POLICY audit_logs_insert_policy ON public.audit_logs;

CREATE POLICY audit_logs_insert_policy ON public.audit_logs
  FOR INSERT
  WITH CHECK (
    public.gymflow_can_access_gym(gym_id)
    AND (
      actor_account_id IS NULL
      OR actor_account_id = public.gymflow_current_account_id()
    )
  );

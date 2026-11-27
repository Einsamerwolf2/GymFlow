-- Support tickets are archived, never deleted.
ALTER TABLE public.support_requests ADD COLUMN archived_at TIMESTAMP(3);
CREATE INDEX support_requests_archived_at_idx ON public.support_requests (archived_at);

-- Only the platform super admin (used by the retention job) may delete old audit logs.
CREATE POLICY audit_logs_retention_delete_policy ON public.audit_logs
  FOR DELETE
  USING (public.gymflow_is_super_admin());

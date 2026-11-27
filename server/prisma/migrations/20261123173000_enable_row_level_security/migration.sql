CREATE OR REPLACE FUNCTION public.gymflow_current_account_id()
RETURNS INTEGER
LANGUAGE SQL
STABLE
AS $$
  SELECT NULLIF(current_setting('gymflow.account_id', true), '')::INTEGER
$$;

CREATE OR REPLACE FUNCTION public.gymflow_current_gym_id()
RETURNS INTEGER
LANGUAGE SQL
STABLE
AS $$
  SELECT NULLIF(current_setting('gymflow.gym_id', true), '')::INTEGER
$$;

CREATE OR REPLACE FUNCTION public.gymflow_current_role()
RETURNS TEXT
LANGUAGE SQL
STABLE
AS $$
  SELECT NULLIF(current_setting('gymflow.role', true), '')
$$;

CREATE OR REPLACE FUNCTION public.gymflow_is_super_admin()
RETURNS BOOLEAN
LANGUAGE SQL
STABLE
AS $$
  SELECT public.gymflow_current_role() = 'SUPER_ADMIN'
$$;

CREATE OR REPLACE FUNCTION public.gymflow_can_access_gym(target_gym_id INTEGER)
RETURNS BOOLEAN
LANGUAGE SQL
STABLE
AS $$
  SELECT target_gym_id IS NOT NULL
    AND (
      public.gymflow_is_super_admin()
      OR target_gym_id = public.gymflow_current_gym_id()
    )
$$;

DO $$
DECLARE
  existing_policy RECORD;
BEGIN
  FOR existing_policy IN
    SELECT schemaname, tablename, policyname
    FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename IN (
        'accounts', 'gyms', 'idempotency_records', 'audit_logs', 'goers',
        'members', 'memberships', 'membership_plans', 'products',
        'product_sales', 'product_sale_items', 'promos', 'payments',
        'attendances', 'body_measurements', 'workout_plans', 'exercises',
        'workout_exercises', 'support_requests', 'migration_batches',
        'migration_rows'
      )
  LOOP
    EXECUTE format(
      'DROP POLICY %I ON %I.%I',
      existing_policy.policyname,
      existing_policy.schemaname,
      existing_policy.tablename
    );
  END LOOP;
END
$$;

ALTER TABLE public._prisma_migrations ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.accounts FORCE ROW LEVEL SECURITY;
ALTER TABLE public.gyms ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.gyms FORCE ROW LEVEL SECURITY;
ALTER TABLE public.idempotency_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.idempotency_records FORCE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs FORCE ROW LEVEL SECURITY;
ALTER TABLE public.goers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.goers FORCE ROW LEVEL SECURITY;
ALTER TABLE public.members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.members FORCE ROW LEVEL SECURITY;
ALTER TABLE public.memberships ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.memberships FORCE ROW LEVEL SECURITY;
ALTER TABLE public.membership_plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.membership_plans FORCE ROW LEVEL SECURITY;
ALTER TABLE public.products ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.products FORCE ROW LEVEL SECURITY;
ALTER TABLE public.product_sales ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.product_sales FORCE ROW LEVEL SECURITY;
ALTER TABLE public.product_sale_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.product_sale_items FORCE ROW LEVEL SECURITY;
ALTER TABLE public.promos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.promos FORCE ROW LEVEL SECURITY;
ALTER TABLE public.payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payments FORCE ROW LEVEL SECURITY;
ALTER TABLE public.attendances ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.attendances FORCE ROW LEVEL SECURITY;
ALTER TABLE public.body_measurements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.body_measurements FORCE ROW LEVEL SECURITY;
ALTER TABLE public.workout_plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.workout_plans FORCE ROW LEVEL SECURITY;
ALTER TABLE public.exercises ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.exercises FORCE ROW LEVEL SECURITY;
ALTER TABLE public.workout_exercises ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.workout_exercises FORCE ROW LEVEL SECURITY;
ALTER TABLE public.support_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.support_requests FORCE ROW LEVEL SECURITY;
ALTER TABLE public.migration_batches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.migration_batches FORCE ROW LEVEL SECURITY;
ALTER TABLE public.migration_rows ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.migration_rows FORCE ROW LEVEL SECURITY;

CREATE POLICY gyms_tenant_policy ON public.gyms
  USING (public.gymflow_can_access_gym(id))
  WITH CHECK (public.gymflow_is_super_admin());

CREATE POLICY accounts_read_policy ON public.accounts
  FOR SELECT
  USING (
    public.gymflow_can_access_gym(gym_id)
    OR id = public.gymflow_current_account_id()
    OR lower(username) = NULLIF(current_setting('gymflow.login_identifier', true), '')
    OR lower(email) = NULLIF(current_setting('gymflow.login_identifier', true), '')
    OR pin_fingerprint = NULLIF(current_setting('gymflow.pin_fingerprint', true), '')
  );
CREATE POLICY accounts_insert_policy ON public.accounts
  FOR INSERT
  WITH CHECK (
    (
      public.gymflow_is_super_admin()
      AND role <> 'SUPER_ADMIN'
    )
    OR (
      public.gymflow_current_role() = 'ADMIN'
      AND gym_id = public.gymflow_current_gym_id()
      AND role NOT IN ('ADMIN', 'SUPER_ADMIN')
    )
  );
CREATE POLICY accounts_update_policy ON public.accounts
  FOR UPDATE
  USING (
    public.gymflow_can_access_gym(gym_id)
    AND (
      public.gymflow_is_super_admin()
      OR public.gymflow_current_role() = 'ADMIN'
      OR id = public.gymflow_current_account_id()
    )
  )
  WITH CHECK (
    public.gymflow_can_access_gym(gym_id)
    AND (
      (
        public.gymflow_is_super_admin()
        AND role <> 'SUPER_ADMIN'
      )
      OR (
        public.gymflow_current_role() = 'ADMIN'
        AND role NOT IN ('ADMIN', 'SUPER_ADMIN')
      )
      OR (
        id = public.gymflow_current_account_id()
        AND role::TEXT = public.gymflow_current_role()
      )
    )
  );

CREATE POLICY idempotency_records_tenant_policy ON public.idempotency_records
  USING (
    public.gymflow_can_access_gym(gym_id)
    AND (
      public.gymflow_is_super_admin()
      OR account_id = public.gymflow_current_account_id()
    )
  )
  WITH CHECK (
    gym_id = public.gymflow_current_gym_id()
    AND account_id = public.gymflow_current_account_id()
  );

CREATE POLICY audit_logs_select_policy ON public.audit_logs
  FOR SELECT
  USING (public.gymflow_can_access_gym(gym_id));
CREATE POLICY audit_logs_insert_policy ON public.audit_logs
  FOR INSERT
  WITH CHECK (
    gym_id = public.gymflow_current_gym_id()
    AND (
      actor_account_id IS NULL
      OR actor_account_id = public.gymflow_current_account_id()
    )
  );

CREATE POLICY goers_tenant_policy ON public.goers
  USING (public.gymflow_can_access_gym(gym_id))
  WITH CHECK (gym_id = public.gymflow_current_gym_id());

CREATE POLICY members_tenant_policy ON public.members
  USING (
    EXISTS (
      SELECT 1 FROM public.goers g
      WHERE g.id = goer_id
        AND public.gymflow_can_access_gym(g.gym_id)
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.goers g
      WHERE g.id = goer_id
        AND g.gym_id = public.gymflow_current_gym_id()
    )
    AND account_id = public.gymflow_current_account_id()
  );

CREATE POLICY memberships_tenant_policy ON public.memberships
  USING (
    EXISTS (
      SELECT 1 FROM public.members m
      JOIN public.goers g ON g.id = m.goer_id
      WHERE m.id = member_id
        AND public.gymflow_can_access_gym(g.gym_id)
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.members m
      JOIN public.goers g ON g.id = m.goer_id
      WHERE m.id = member_id
        AND g.gym_id = public.gymflow_current_gym_id()
    )
    AND (
      plan_id IS NULL
      OR EXISTS (
        SELECT 1 FROM public.membership_plans mp
        WHERE mp.id = plan_id
          AND mp.gym_id = public.gymflow_current_gym_id()
      )
    )
  );

CREATE POLICY membership_plans_tenant_policy ON public.membership_plans
  USING (public.gymflow_can_access_gym(gym_id))
  WITH CHECK (gym_id = public.gymflow_current_gym_id());

CREATE POLICY products_tenant_policy ON public.products
  USING (public.gymflow_can_access_gym(gym_id))
  WITH CHECK (gym_id = public.gymflow_current_gym_id());

CREATE POLICY product_sales_tenant_policy ON public.product_sales
  USING (public.gymflow_can_access_gym(gym_id))
  WITH CHECK (
    gym_id = public.gymflow_current_gym_id()
    AND created_by_account_id = public.gymflow_current_account_id()
    AND (
      member_id IS NULL
      OR EXISTS (
        SELECT 1 FROM public.members m
        JOIN public.goers g ON g.id = m.goer_id
        WHERE m.id = member_id
          AND g.gym_id = public.gymflow_current_gym_id()
      )
    )
  );

CREATE POLICY product_sale_items_tenant_policy ON public.product_sale_items
  USING (
    EXISTS (
      SELECT 1 FROM public.product_sales ps
      WHERE ps.id = sale_id
        AND public.gymflow_can_access_gym(ps.gym_id)
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.product_sales ps
      JOIN public.products p ON p.id = product_id
      WHERE ps.id = sale_id
        AND ps.gym_id = public.gymflow_current_gym_id()
        AND p.gym_id = public.gymflow_current_gym_id()
    )
  );

CREATE POLICY promos_tenant_policy ON public.promos
  USING (public.gymflow_can_access_gym(gym_id))
  WITH CHECK (gym_id = public.gymflow_current_gym_id());

CREATE POLICY payments_tenant_policy ON public.payments
  USING (
    EXISTS (
      SELECT 1 FROM public.members m
      JOIN public.goers g ON g.id = m.goer_id
      WHERE m.id = member_id
        AND public.gymflow_can_access_gym(g.gym_id)
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.members m
      JOIN public.goers g ON g.id = m.goer_id
      WHERE m.id = member_id
        AND g.gym_id = public.gymflow_current_gym_id()
    )
    AND (
      membership_id IS NULL
      OR EXISTS (
        SELECT 1 FROM public.memberships ms
        WHERE ms.id = membership_id
          AND ms.member_id = member_id
      )
    )
    AND (
      promo_id IS NULL
      OR EXISTS (
        SELECT 1 FROM public.promos p
        WHERE p.id = promo_id
          AND p.gym_id = public.gymflow_current_gym_id()
      )
    )
  );

CREATE POLICY attendances_tenant_policy ON public.attendances
  USING (
    EXISTS (
      SELECT 1 FROM public.goers g
      WHERE g.id = goer_id
        AND public.gymflow_can_access_gym(g.gym_id)
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.goers g
      WHERE g.id = goer_id
        AND g.gym_id = public.gymflow_current_gym_id()
    )
  );

CREATE POLICY body_measurements_tenant_policy ON public.body_measurements
  USING (
    EXISTS (
      SELECT 1 FROM public.goers g
      WHERE g.id = goer_id
        AND public.gymflow_can_access_gym(g.gym_id)
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.goers g
      WHERE g.id = goer_id
        AND g.gym_id = public.gymflow_current_gym_id()
    )
  );

CREATE POLICY workout_plans_tenant_policy ON public.workout_plans
  USING (
    EXISTS (
      SELECT 1 FROM public.goers g
      WHERE g.id = goer_id
        AND public.gymflow_can_access_gym(g.gym_id)
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.goers g
      WHERE g.id = goer_id
        AND g.gym_id = public.gymflow_current_gym_id()
    )
  );

CREATE POLICY exercises_read_policy ON public.exercises
  FOR SELECT
  USING (public.gymflow_current_account_id() IS NOT NULL);
CREATE POLICY exercises_write_policy ON public.exercises
  FOR ALL
  USING (
    public.gymflow_current_role() IN ('SUPER_ADMIN', 'ADMIN', 'MANAGER', 'TRAINER')
  )
  WITH CHECK (
    public.gymflow_current_role() IN ('SUPER_ADMIN', 'ADMIN', 'MANAGER', 'TRAINER')
  );

CREATE POLICY workout_exercises_tenant_policy ON public.workout_exercises
  USING (
    EXISTS (
      SELECT 1 FROM public.workout_plans wp
      JOIN public.goers g ON g.id = wp.goer_id
      WHERE wp.id = workout_id
        AND public.gymflow_can_access_gym(g.gym_id)
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.workout_plans wp
      JOIN public.goers g ON g.id = wp.goer_id
      WHERE wp.id = workout_id
        AND g.gym_id = public.gymflow_current_gym_id()
    )
  );

CREATE POLICY support_requests_read_policy ON public.support_requests
  FOR SELECT
  USING (
    public.gymflow_is_super_admin()
    OR (
      gym_id IS NOT NULL
      AND gym_id = public.gymflow_current_gym_id()
    )
    OR submission_key = NULLIF(current_setting('gymflow.support_key', true), '')
  );
CREATE POLICY support_requests_insert_policy ON public.support_requests
  FOR INSERT
  WITH CHECK (
    (
      gym_id IS NULL
      AND submitted_by_account_id IS NULL
    )
    OR (
      gym_id = public.gymflow_current_gym_id()
      AND submitted_by_account_id = public.gymflow_current_account_id()
    )
  );
CREATE POLICY support_requests_update_policy ON public.support_requests
  FOR UPDATE
  USING (public.gymflow_is_super_admin())
  WITH CHECK (public.gymflow_is_super_admin());

CREATE POLICY migration_batches_tenant_policy ON public.migration_batches
  USING (public.gymflow_can_access_gym(gym_id))
  WITH CHECK (
    gym_id = public.gymflow_current_gym_id()
    AND created_by_account_id = public.gymflow_current_account_id()
  );

CREATE POLICY migration_rows_tenant_policy ON public.migration_rows
  USING (
    EXISTS (
      SELECT 1 FROM public.migration_batches mb
      WHERE mb.id = batch_id
        AND public.gymflow_can_access_gym(mb.gym_id)
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.migration_batches mb
      WHERE mb.id = batch_id
        AND mb.gym_id = public.gymflow_current_gym_id()
    )
  );

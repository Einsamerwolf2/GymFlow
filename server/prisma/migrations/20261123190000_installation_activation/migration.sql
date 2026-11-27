CREATE TABLE public.installation_activation_codes (
  id SERIAL PRIMARY KEY,
  gym_id INTEGER NOT NULL,
  created_by_account_id INTEGER NOT NULL,
  code_hash CHAR(64) NOT NULL UNIQUE,
  expires_at TIMESTAMP(3) NOT NULL,
  used_at TIMESTAMP(3),
  created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT installation_activation_codes_gym_id_fkey
    FOREIGN KEY (gym_id) REFERENCES public.gyms(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT installation_activation_codes_created_by_account_id_fkey
    FOREIGN KEY (created_by_account_id) REFERENCES public.accounts(id) ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE INDEX installation_activation_codes_gym_id_expires_at_idx
  ON public.installation_activation_codes(gym_id, expires_at);

CREATE TABLE public.client_installations (
  installation_id UUID PRIMARY KEY,
  gym_id INTEGER NOT NULL,
  activation_code_id INTEGER NOT NULL UNIQUE,
  token_hash CHAR(64) NOT NULL,
  activated_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  revoked_at TIMESTAMP(3),
  CONSTRAINT client_installations_gym_id_fkey
    FOREIGN KEY (gym_id) REFERENCES public.gyms(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT client_installations_activation_code_id_fkey
    FOREIGN KEY (activation_code_id) REFERENCES public.installation_activation_codes(id) ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE INDEX client_installations_gym_id_activated_at_idx
  ON public.client_installations(gym_id, activated_at);

ALTER TABLE public.installation_activation_codes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.installation_activation_codes FORCE ROW LEVEL SECURITY;
ALTER TABLE public.client_installations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.client_installations FORCE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.gymflow_current_installation_id()
RETURNS UUID
LANGUAGE SQL
STABLE
AS $$
  SELECT NULLIF(current_setting('gymflow.installation_id', true), '')::UUID
$$;

CREATE OR REPLACE FUNCTION public.gymflow_current_activation_code_hash()
RETURNS TEXT
LANGUAGE SQL
STABLE
AS $$
  SELECT NULLIF(current_setting('gymflow.activation_code_hash', true), '')
$$;

CREATE OR REPLACE FUNCTION public.gymflow_can_access_gym(target_gym_id INTEGER)
RETURNS BOOLEAN
LANGUAGE SQL
STABLE
AS $$
  SELECT target_gym_id IS NOT NULL
    AND target_gym_id = public.gymflow_current_gym_id()
$$;

DROP POLICY gyms_tenant_policy ON public.gyms;
CREATE POLICY gyms_tenant_policy ON public.gyms
  USING (
    public.gymflow_is_super_admin()
    OR id = public.gymflow_current_gym_id()
  )
  WITH CHECK (public.gymflow_is_super_admin());

DROP POLICY accounts_read_policy ON public.accounts;
CREATE POLICY accounts_read_policy ON public.accounts
  FOR SELECT
  USING (
    public.gymflow_is_super_admin()
    OR public.gymflow_can_access_gym(gym_id)
    OR id = public.gymflow_current_account_id()
    OR lower(username) = NULLIF(current_setting('gymflow.login_identifier', true), '')
    OR lower(email) = NULLIF(current_setting('gymflow.login_identifier', true), '')
    OR pin_fingerprint = NULLIF(current_setting('gymflow.pin_fingerprint', true), '')
  );

DROP POLICY accounts_update_policy ON public.accounts;
CREATE POLICY accounts_update_policy ON public.accounts
  FOR UPDATE
  USING (
    (
      public.gymflow_is_super_admin()
      OR public.gymflow_can_access_gym(gym_id)
    )
    AND (
      public.gymflow_is_super_admin()
      OR public.gymflow_current_role() = 'ADMIN'
      OR id = public.gymflow_current_account_id()
    )
  )
  WITH CHECK (
    (
      public.gymflow_is_super_admin()
      OR public.gymflow_can_access_gym(gym_id)
    )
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

CREATE POLICY installation_activation_codes_read_policy
  ON public.installation_activation_codes
  FOR SELECT
  USING (
    public.gymflow_is_super_admin()
    OR code_hash = public.gymflow_current_activation_code_hash()
  );

CREATE POLICY installation_activation_codes_insert_policy
  ON public.installation_activation_codes
  FOR INSERT
  WITH CHECK (public.gymflow_is_super_admin());

CREATE POLICY installation_activation_codes_update_policy
  ON public.installation_activation_codes
  FOR UPDATE
  USING (
    public.gymflow_is_super_admin()
    OR code_hash = public.gymflow_current_activation_code_hash()
  )
  WITH CHECK (
    public.gymflow_is_super_admin()
    OR code_hash = public.gymflow_current_activation_code_hash()
  );

CREATE POLICY client_installations_read_policy
  ON public.client_installations
  FOR SELECT
  USING (
    public.gymflow_is_super_admin()
    OR installation_id = public.gymflow_current_installation_id()
  );

CREATE POLICY client_installations_insert_policy
  ON public.client_installations
  FOR INSERT
  WITH CHECK (
    installation_id = public.gymflow_current_installation_id()
    AND EXISTS (
      SELECT 1
      FROM public.installation_activation_codes code
      WHERE code.id = activation_code_id
        AND code.gym_id = gym_id
        AND code.used_at IS NOT NULL
        AND code.code_hash = public.gymflow_current_activation_code_hash()
    )
  );

ALTER TABLE public.installation_activation_codes
  ADD COLUMN installation_id UUID;

DROP POLICY client_installations_insert_policy
  ON public.client_installations;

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
        AND code.installation_id = public.gymflow_current_installation_id()
        AND code.used_at IS NOT NULL
        AND code.code_hash = public.gymflow_current_activation_code_hash()
    )
  );

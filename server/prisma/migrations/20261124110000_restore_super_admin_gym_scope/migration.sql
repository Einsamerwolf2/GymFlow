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

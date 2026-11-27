ALTER TABLE public.membership_plans
  ADD COLUMN is_promotional BOOLEAN NOT NULL DEFAULT FALSE;

-- Keep public Data API access limited to signed-in users and ensure every
-- policy performs an explicit ownership check for the authenticated role.
ALTER POLICY "Users can view their own profile" ON public.profiles
  TO authenticated USING ((SELECT auth.uid()) = id);
ALTER POLICY "Users can update their own profile" ON public.profiles
  TO authenticated
  USING ((SELECT auth.uid()) = id)
  WITH CHECK ((SELECT auth.uid()) = id);
ALTER POLICY "Users can insert their own profile" ON public.profiles
  TO authenticated WITH CHECK ((SELECT auth.uid()) = id);

ALTER POLICY "Users can view their own categories" ON public.categories
  TO authenticated USING ((SELECT auth.uid()) = user_id);
ALTER POLICY "Users can create their own categories" ON public.categories
  TO authenticated WITH CHECK ((SELECT auth.uid()) = user_id);
ALTER POLICY "Users can update their own categories" ON public.categories
  TO authenticated
  USING ((SELECT auth.uid()) = user_id)
  WITH CHECK ((SELECT auth.uid()) = user_id);
ALTER POLICY "Users can delete their own categories" ON public.categories
  TO authenticated USING ((SELECT auth.uid()) = user_id);

ALTER POLICY "Users can view their own habits" ON public.habits
  TO authenticated USING ((SELECT auth.uid()) = user_id);
ALTER POLICY "Users can create their own habits" ON public.habits
  TO authenticated WITH CHECK ((SELECT auth.uid()) = user_id);
ALTER POLICY "Users can update their own habits" ON public.habits
  TO authenticated
  USING ((SELECT auth.uid()) = user_id)
  WITH CHECK ((SELECT auth.uid()) = user_id);
ALTER POLICY "Users can delete their own habits" ON public.habits
  TO authenticated USING ((SELECT auth.uid()) = user_id);

ALTER POLICY "Users can view completions for their own habits"
  ON public.habit_completions TO authenticated
  USING (EXISTS (
    SELECT 1 FROM public.habits
    WHERE habits.id = habit_completions.habit_id
      AND habits.user_id = (SELECT auth.uid())
  ));
ALTER POLICY "Users can create completions for their own habits"
  ON public.habit_completions TO authenticated
  WITH CHECK (EXISTS (
    SELECT 1 FROM public.habits
    WHERE habits.id = habit_completions.habit_id
      AND habits.user_id = (SELECT auth.uid())
  ));
ALTER POLICY "Users can update completions for their own habits"
  ON public.habit_completions TO authenticated
  USING (EXISTS (
    SELECT 1 FROM public.habits
    WHERE habits.id = habit_completions.habit_id
      AND habits.user_id = (SELECT auth.uid())
  ))
  WITH CHECK (EXISTS (
    SELECT 1 FROM public.habits
    WHERE habits.id = habit_completions.habit_id
      AND habits.user_id = (SELECT auth.uid())
  ));
ALTER POLICY "Users can delete completions for their own habits"
  ON public.habit_completions TO authenticated
  USING (EXISTS (
    SELECT 1 FROM public.habits
    WHERE habits.id = habit_completions.habit_id
      AND habits.user_id = (SELECT auth.uid())
  ));

ALTER POLICY "Users can view their own journal entries"
  ON public.journal_entries TO authenticated
  USING ((SELECT auth.uid()) = user_id);
ALTER POLICY "Users can create their own journal entries"
  ON public.journal_entries TO authenticated
  WITH CHECK ((SELECT auth.uid()) = user_id);
ALTER POLICY "Users can update their own journal entries"
  ON public.journal_entries TO authenticated
  USING ((SELECT auth.uid()) = user_id)
  WITH CHECK ((SELECT auth.uid()) = user_id);
ALTER POLICY "Users can delete their own journal entries"
  ON public.journal_entries TO authenticated
  USING ((SELECT auth.uid()) = user_id);

ALTER POLICY "Users can view attachments for their own journal entries"
  ON public.journal_attachments TO authenticated
  USING (EXISTS (
    SELECT 1 FROM public.journal_entries
    WHERE journal_entries.id = journal_attachments.entry_id
      AND journal_entries.user_id = (SELECT auth.uid())
  ));
ALTER POLICY "Users can create attachments for their own journal entries"
  ON public.journal_attachments TO authenticated
  WITH CHECK (EXISTS (
    SELECT 1 FROM public.journal_entries
    WHERE journal_entries.id = journal_attachments.entry_id
      AND journal_entries.user_id = (SELECT auth.uid())
  ));
ALTER POLICY "Users can update attachments for their own journal entries"
  ON public.journal_attachments TO authenticated
  USING (EXISTS (
    SELECT 1 FROM public.journal_entries
    WHERE journal_entries.id = journal_attachments.entry_id
      AND journal_entries.user_id = (SELECT auth.uid())
  ))
  WITH CHECK (EXISTS (
    SELECT 1 FROM public.journal_entries
    WHERE journal_entries.id = journal_attachments.entry_id
      AND journal_entries.user_id = (SELECT auth.uid())
  ));
ALTER POLICY "Users can delete attachments for their own journal entries"
  ON public.journal_attachments TO authenticated
  USING (EXISTS (
    SELECT 1 FROM public.journal_entries
    WHERE journal_entries.id = journal_attachments.entry_id
      AND journal_entries.user_id = (SELECT auth.uid())
  ));

ALTER POLICY "Users can manage their own notes" ON public.notes
  TO authenticated
  USING ((SELECT auth.uid()) = user_id)
  WITH CHECK ((SELECT auth.uid()) = user_id);
ALTER POLICY "Users can read their privacy preferences"
  ON public.privacy_settings TO authenticated
  USING ((SELECT auth.uid()) = user_id);
ALTER POLICY "Users can manage their own day tasks" ON public.day_tasks
  TO authenticated
  USING ((SELECT auth.uid()) = user_id)
  WITH CHECK ((SELECT auth.uid()) = user_id);
ALTER POLICY "Users can manage their own day task assignment history"
  ON public.day_task_assignment_events TO authenticated
  USING ((SELECT auth.uid()) = user_id)
  WITH CHECK ((SELECT auth.uid()) = user_id);

ALTER POLICY "Users can view their own journal templates"
  ON public.journal_templates TO authenticated
  USING ((SELECT auth.uid()) = user_id);
ALTER POLICY "Users can create their own journal templates"
  ON public.journal_templates TO authenticated
  WITH CHECK ((SELECT auth.uid()) = user_id);
ALTER POLICY "Users can update their own journal templates"
  ON public.journal_templates TO authenticated
  USING ((SELECT auth.uid()) = user_id)
  WITH CHECK ((SELECT auth.uid()) = user_id);
ALTER POLICY "Users can delete their own journal templates"
  ON public.journal_templates TO authenticated
  USING ((SELECT auth.uid()) = user_id);

-- RLS controls rows, while grants control whether a role can reach an object.
-- The app never needs anonymous table access or elevated table privileges.
REVOKE ALL PRIVILEGES ON ALL TABLES IN SCHEMA public FROM anon, authenticated;
REVOKE ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public FROM anon, authenticated;

GRANT SELECT, INSERT, UPDATE ON public.profiles TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON
  public.categories,
  public.habits,
  public.habit_completions,
  public.journal_entries,
  public.journal_attachments,
  public.notes,
  public.day_tasks,
  public.day_task_assignment_events,
  public.journal_templates
TO authenticated;
GRANT SELECT ON public.privacy_settings TO authenticated;

-- Existing projects retain legacy default grants. New application objects
-- should not automatically become anonymous APIs or gain TRUNCATE privileges.
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE ALL ON TABLES FROM anon, authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE ALL ON SEQUENCES FROM anon, authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC, anon, authenticated;

-- Trigger functions must not be callable through the Data API.
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  INSERT INTO public.profiles (id, display_name, timezone)
  VALUES (
    NEW.id,
    COALESCE(NEW.raw_user_meta_data->>'full_name', NEW.email),
    'UTC'
  );
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.keep_one_journal_template_default()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  IF NEW.is_default THEN
    UPDATE public.journal_templates
      SET is_default = FALSE
      WHERE user_id = NEW.user_id
        AND id IS DISTINCT FROM NEW.id
        AND is_default;
  END IF;
  RETURN NEW;
END;
$$;

-- These three RPCs intentionally bypass privacy_settings RLS. They bind every
-- operation to auth.uid(), use fully qualified objects, and reject anon calls.
CREATE OR REPLACE FUNCTION public.set_privacy_pin(
  p_pin TEXT,
  p_duration INTEGER DEFAULT 15
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user_id UUID := auth.uid();
BEGIN
  IF v_user_id IS NULL OR p_pin !~ '^\d{6}$'
     OR p_duration NOT BETWEEN 1 AND 480 THEN
    RAISE EXCEPTION 'Invalid privacy settings';
  END IF;

  INSERT INTO public.privacy_settings (
    user_id,
    pin_hash,
    unlock_duration_minutes,
    failed_attempts,
    locked_until,
    updated_at
  )
  VALUES (
    v_user_id,
    extensions.crypt(p_pin, extensions.gen_salt('bf')),
    p_duration,
    0,
    NULL,
    pg_catalog.now()
  )
  ON CONFLICT (user_id) DO UPDATE SET
    pin_hash = EXCLUDED.pin_hash,
    unlock_duration_minutes = EXCLUDED.unlock_duration_minutes,
    failed_attempts = 0,
    locked_until = NULL,
    updated_at = pg_catalog.now();
END;
$$;

CREATE OR REPLACE FUNCTION public.verify_privacy_pin(p_pin TEXT)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user_id UUID := auth.uid();
  settings public.privacy_settings%ROWTYPE;
BEGIN
  IF v_user_id IS NULL OR p_pin !~ '^\d{6}$' THEN
    RETURN FALSE;
  END IF;

  SELECT * INTO settings
  FROM public.privacy_settings
  WHERE user_id = v_user_id
  FOR UPDATE;

  IF NOT FOUND OR settings.pin_hash IS NULL
     OR (settings.locked_until IS NOT NULL
         AND settings.locked_until > pg_catalog.now()) THEN
    RETURN FALSE;
  END IF;

  IF extensions.crypt(p_pin, settings.pin_hash) = settings.pin_hash THEN
    UPDATE public.privacy_settings
      SET failed_attempts = 0,
          locked_until = NULL,
          updated_at = pg_catalog.now()
      WHERE user_id = v_user_id;
    RETURN TRUE;
  END IF;

  UPDATE public.privacy_settings
    SET failed_attempts = failed_attempts + 1,
        locked_until = CASE
          WHEN failed_attempts + 1 >= 5
            THEN pg_catalog.now() + INTERVAL '15 minutes'
          ELSE locked_until
        END,
        updated_at = pg_catalog.now()
    WHERE user_id = v_user_id;
  RETURN FALSE;
END;
$$;

CREATE OR REPLACE FUNCTION public.remove_privacy_pin(p_pin TEXT)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user_id UUID := auth.uid();
BEGIN
  IF v_user_id IS NULL OR NOT public.verify_privacy_pin(p_pin) THEN
    RETURN FALSE;
  END IF;

  UPDATE public.privacy_settings
    SET pin_hash = NULL,
        failed_attempts = 0,
        locked_until = NULL,
        updated_at = pg_catalog.now()
    WHERE user_id = v_user_id;
  RETURN TRUE;
END;
$$;

REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA public
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.set_privacy_pin(TEXT, INTEGER)
  TO authenticated;
GRANT EXECUTE ON FUNCTION public.verify_privacy_pin(TEXT)
  TO authenticated;
GRANT EXECUTE ON FUNCTION public.remove_privacy_pin(TEXT)
  TO authenticated;

NOTIFY pgrst, 'reload schema';

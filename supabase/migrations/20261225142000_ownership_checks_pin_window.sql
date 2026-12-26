-- Ownership checks on two parent references, and a fresh PIN attempt count after a lockout expires.
-- A habit's category and an assignment event's task must belong to the signed-in user: the foreign keys
-- only prove the parent exists. No row is changed or deleted, and every statement is safe to run twice.
-- ALTER POLICY keeps each policy's role and USING clause. WITH CHECK applies to every new row version, so a
-- habit that already points at another user's category must get an owned category or none to be updated.

ALTER POLICY "Users can create their own habits" ON public.habits
  WITH CHECK (
    (SELECT auth.uid()) = user_id
    AND (category_id IS NULL OR EXISTS (
      SELECT 1 FROM public.categories
      WHERE categories.id = habits.category_id
        AND categories.user_id = (SELECT auth.uid())
    ))
  );
ALTER POLICY "Users can update their own habits" ON public.habits
  WITH CHECK (
    (SELECT auth.uid()) = user_id
    AND (category_id IS NULL OR EXISTS (
      SELECT 1 FROM public.categories
      WHERE categories.id = habits.category_id
        AND categories.user_id = (SELECT auth.uid())
    ))
  );

ALTER POLICY "Users can manage their own day task assignment history"
  ON public.day_task_assignment_events
  WITH CHECK (
    (SELECT auth.uid()) = user_id
    AND EXISTS (
      SELECT 1 FROM public.day_tasks
      WHERE day_tasks.id = day_task_assignment_events.task_id
        AND day_tasks.user_id = (SELECT auth.uid())
    )
  );

-- An expired lockout starts a new count of five, and a null PIN no longer uses up an attempt.
-- The clock is read after the row lock, so a call that waited for the lock sees the current time.
CREATE OR REPLACE FUNCTION public.verify_privacy_pin(p_pin TEXT)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user_id UUID := auth.uid();
  settings public.privacy_settings%ROWTYPE;
  v_now TIMESTAMPTZ;
  v_attempts INTEGER;
BEGIN
  IF v_user_id IS NULL OR p_pin IS NULL OR p_pin !~ '^\d{6}$' THEN
    RETURN FALSE;
  END IF;

  SELECT * INTO settings
  FROM public.privacy_settings
  WHERE user_id = v_user_id
  FOR UPDATE;
  v_now := pg_catalog.clock_timestamp();

  IF NOT FOUND OR settings.pin_hash IS NULL
     OR (settings.locked_until IS NOT NULL
         AND settings.locked_until > v_now) THEN
    RETURN FALSE;
  END IF;

  IF extensions.crypt(p_pin, settings.pin_hash) = settings.pin_hash THEN
    UPDATE public.privacy_settings
      SET failed_attempts = 0,
          locked_until = NULL,
          updated_at = v_now
      WHERE user_id = v_user_id;
    RETURN TRUE;
  END IF;

  -- A lockout still set here has expired.
  v_attempts := CASE
    WHEN settings.locked_until IS NOT NULL THEN 1
    ELSE settings.failed_attempts + 1
  END;

  UPDATE public.privacy_settings
    SET failed_attempts = v_attempts,
        locked_until = CASE
          WHEN v_attempts >= 5 THEN v_now + INTERVAL '15 minutes'
          ELSE NULL
        END,
        updated_at = v_now
    WHERE user_id = v_user_id;
  RETURN FALSE;
END;
$$;

REVOKE ALL ON FUNCTION public.verify_privacy_pin(TEXT)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.verify_privacy_pin(TEXT)
  TO authenticated;

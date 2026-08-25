-- DLC Phase 1: historical day-task state, numeric trackers, and quote library.

ALTER TABLE public.habits
  ADD COLUMN tracker_mode TEXT NOT NULL DEFAULT 'choice',
  ADD CONSTRAINT habits_tracker_mode_valid
    CHECK (tracker_mode IN ('choice', 'number'));

ALTER TABLE public.habit_completions
  ALTER COLUMN value TYPE NUMERIC USING value::NUMERIC;

CREATE TABLE public.day_task_states (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  task_id UUID NOT NULL REFERENCES public.day_tasks(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  state_date DATE NOT NULL,
  current_value INTEGER CHECK (current_value >= 0),
  completed_time TIME,
  submitted_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT day_task_states_unique_date UNIQUE (task_id, state_date)
);

CREATE INDEX idx_day_task_states_user_date
  ON public.day_task_states(user_id, state_date, task_id);

INSERT INTO public.day_task_states (
  task_id, user_id, state_date, current_value, completed_time,
  submitted_at, completed_at, created_at, updated_at
)
SELECT
  id, user_id, task_date, current_value, completed_time,
  submitted_at, completed_at, created_at, updated_at
FROM public.day_tasks;

ALTER TABLE public.day_task_states ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Users can manage their own day task states"
  ON public.day_task_states FOR ALL TO authenticated
  USING ((SELECT auth.uid()) = user_id)
  WITH CHECK (
    (SELECT auth.uid()) = user_id
    AND EXISTS (
      SELECT 1 FROM public.day_tasks
      WHERE day_tasks.id = day_task_states.task_id
        AND day_tasks.user_id = (SELECT auth.uid())
    )
  );

CREATE TRIGGER update_day_task_states_updated_at
  BEFORE UPDATE ON public.day_task_states
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

CREATE OR REPLACE FUNCTION public.record_day_task_assignment()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  IF TG_OP = 'INSERT' OR NEW.task_date IS DISTINCT FROM OLD.task_date THEN
    INSERT INTO public.day_task_assignment_events (
      task_id, user_id, assigned_date, effective_at
    ) VALUES (NEW.id, NEW.user_id, NEW.task_date, NOW());
  END IF;
  RETURN NEW;
END;
$$;

-- Migration 014 predated automatic event recording. Seed only tasks that do
-- not already have an assignment event; older moves remain unknowable.
INSERT INTO public.day_task_assignment_events (
  task_id, user_id, assigned_date, effective_at
)
SELECT task.id, task.user_id, task.task_date, task.created_at
FROM public.day_tasks AS task
WHERE NOT EXISTS (
  SELECT 1 FROM public.day_task_assignment_events AS event
  WHERE event.task_id = task.id
);

CREATE TRIGGER record_day_task_assignment_after_change
  AFTER INSERT OR UPDATE OF task_date ON public.day_tasks
  FOR EACH ROW EXECUTE FUNCTION public.record_day_task_assignment();

CREATE TABLE public.quotes (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  excerpt TEXT NOT NULL,
  author TEXT,
  source TEXT,
  is_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT quotes_excerpt_length
    CHECK (char_length(btrim(excerpt)) BETWEEN 1 AND 600),
  CONSTRAINT quotes_author_not_blank
    CHECK (author IS NULL OR btrim(author) <> ''),
  CONSTRAINT quotes_source_not_blank
    CHECK (source IS NULL OR btrim(source) <> '')
);

CREATE INDEX idx_quotes_user_enabled
  ON public.quotes(user_id, is_enabled, updated_at DESC);

ALTER TABLE public.quotes ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Users can manage their own quotes"
  ON public.quotes FOR ALL TO authenticated
  USING ((SELECT auth.uid()) = user_id)
  WITH CHECK ((SELECT auth.uid()) = user_id);

CREATE TRIGGER update_quotes_updated_at
  BEFORE UPDATE ON public.quotes
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

REVOKE ALL PRIVILEGES ON public.day_task_states, public.quotes FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.day_task_states, public.quotes TO authenticated;

COMMENT ON COLUMN public.habits.tracker_mode IS
  'Choice preserves the original two-label tracker; Number stores signed decimal values in habit_completions.value.';
COMMENT ON TABLE public.day_task_states IS
  'Date-keyed snapshots; the latest row on or before a selected date is its effective task state.';

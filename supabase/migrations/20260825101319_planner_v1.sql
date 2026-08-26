-- Planner V1: local weekly schedule, recurring blocks, reminders, and typed daily logs.

CREATE TABLE public.planner_calendars (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  color_token TEXT NOT NULL DEFAULT 'sage',
  position INTEGER NOT NULL DEFAULT 0,
  is_default BOOLEAN NOT NULL DEFAULT FALSE,
  is_visible BOOLEAN NOT NULL DEFAULT TRUE,
  is_private BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT planner_calendars_name_length CHECK (char_length(btrim(name)) BETWEEN 1 AND 80),
  CONSTRAINT planner_calendars_color CHECK (color_token IN ('sage', 'forest', 'sky', 'blue', 'violet', 'rose', 'amber', 'clay')),
  CONSTRAINT planner_calendars_position CHECK (position BETWEEN 0 AND 9999)
);
CREATE UNIQUE INDEX planner_calendars_user_name_unique ON public.planner_calendars(user_id, lower(name));
CREATE UNIQUE INDEX planner_calendars_one_default ON public.planner_calendars(user_id) WHERE is_default;
CREATE INDEX planner_calendars_user_order ON public.planner_calendars(user_id, position, created_at);

CREATE TABLE public.planner_events (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  calendar_id UUID NOT NULL REFERENCES public.planner_calendars(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  is_all_day BOOLEAN NOT NULL DEFAULT FALSE,
  start_date DATE NOT NULL,
  start_time TIME,
  duration_minutes INTEGER,
  all_day_duration_days INTEGER NOT NULL DEFAULT 1,
  location TEXT,
  notes TEXT,
  recurrence JSONB,
  recurrence_until DATE,
  reminder_offsets INTEGER[] NOT NULL DEFAULT '{}',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT planner_events_title_length CHECK (char_length(btrim(title)) BETWEEN 1 AND 200),
  CONSTRAINT planner_events_location_length CHECK (location IS NULL OR char_length(location) <= 500),
  CONSTRAINT planner_events_notes_length CHECK (notes IS NULL OR char_length(notes) <= 10000),
  CONSTRAINT planner_events_time_shape CHECK (
    (is_all_day AND start_time IS NULL AND duration_minutes IS NULL AND all_day_duration_days BETWEEN 1 AND 366)
    OR
    (NOT is_all_day AND start_time IS NOT NULL AND duration_minutes BETWEEN 15 AND 2880 AND all_day_duration_days = 1)
  ),
  CONSTRAINT planner_events_recurrence_object CHECK (recurrence IS NULL OR jsonb_typeof(recurrence) = 'object'),
  CONSTRAINT planner_events_recurrence_boundary CHECK (
    (recurrence IS NULL AND recurrence_until = start_date)
    OR (recurrence IS NOT NULL AND (recurrence_until IS NULL OR recurrence_until >= start_date))
  ),
  CONSTRAINT planner_events_reminders CHECK (
    cardinality(reminder_offsets) <= 8
    AND 0 <= ALL(reminder_offsets) AND 525600 >= ALL(reminder_offsets)
  )
);
CREATE INDEX planner_events_user_range ON public.planner_events(user_id, start_date, recurrence_until);
CREATE INDEX planner_events_calendar_range ON public.planner_events(calendar_id, start_date);

CREATE TABLE public.planner_event_exceptions (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  event_id UUID NOT NULL REFERENCES public.planner_events(id) ON DELETE CASCADE,
  original_date DATE NOT NULL,
  is_cancelled BOOLEAN NOT NULL DEFAULT FALSE,
  override_data JSONB,
  moved_date DATE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT planner_event_exceptions_unique UNIQUE (event_id, original_date),
  CONSTRAINT planner_event_exceptions_shape CHECK (
    (is_cancelled AND override_data IS NULL AND moved_date IS NULL)
    OR (NOT is_cancelled AND override_data IS NOT NULL AND jsonb_typeof(override_data) = 'object')
  )
);
CREATE INDEX planner_event_exceptions_user_original ON public.planner_event_exceptions(user_id, original_date);
CREATE INDEX planner_event_exceptions_user_moved ON public.planner_event_exceptions(user_id, moved_date) WHERE moved_date IS NOT NULL;

CREATE TABLE public.planner_blocks (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  source_type TEXT NOT NULL,
  task_id UUID REFERENCES public.day_tasks(id) ON DELETE CASCADE,
  habit_id UUID REFERENCES public.habits(id) ON DELETE CASCADE,
  start_date DATE NOT NULL,
  start_time TIME NOT NULL,
  duration_minutes INTEGER NOT NULL DEFAULT 30,
  reminder_offsets INTEGER[] NOT NULL DEFAULT '{}',
  quota_weekdays SMALLINT[] NOT NULL DEFAULT '{}',
  is_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT planner_blocks_source CHECK (
    (source_type = 'task' AND task_id IS NOT NULL AND habit_id IS NULL)
    OR (source_type = 'habit' AND habit_id IS NOT NULL AND task_id IS NULL)
  ),
  CONSTRAINT planner_blocks_duration CHECK (duration_minutes BETWEEN 15 AND 1440 AND duration_minutes % 15 = 0),
  CONSTRAINT planner_blocks_reminders CHECK (
    cardinality(reminder_offsets) <= 8
    AND 0 <= ALL(reminder_offsets) AND 525600 >= ALL(reminder_offsets)
  ),
  CONSTRAINT planner_blocks_quota_weekdays CHECK (
    cardinality(quota_weekdays) <= 7
    AND 0 <= ALL(quota_weekdays) AND 6 >= ALL(quota_weekdays)
  )
);
CREATE INDEX planner_blocks_user_date ON public.planner_blocks(user_id, start_date, is_enabled);
CREATE INDEX planner_blocks_task ON public.planner_blocks(task_id) WHERE task_id IS NOT NULL;
CREATE INDEX planner_blocks_habit ON public.planner_blocks(habit_id) WHERE habit_id IS NOT NULL;

CREATE TABLE public.planner_block_exceptions (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  block_id UUID NOT NULL REFERENCES public.planner_blocks(id) ON DELETE CASCADE,
  original_date DATE NOT NULL,
  is_skipped BOOLEAN NOT NULL DEFAULT FALSE,
  moved_date DATE,
  start_time TIME,
  duration_minutes INTEGER,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT planner_block_exceptions_unique UNIQUE (block_id, original_date),
  CONSTRAINT planner_block_exceptions_override CHECK (
    is_skipped OR moved_date IS NOT NULL OR start_time IS NOT NULL OR duration_minutes IS NOT NULL
  ),
  CONSTRAINT planner_block_exceptions_duration CHECK (duration_minutes IS NULL OR (duration_minutes BETWEEN 15 AND 1440 AND duration_minutes % 15 = 0))
);
CREATE INDEX planner_block_exceptions_user_original ON public.planner_block_exceptions(user_id, original_date);
CREATE INDEX planner_block_exceptions_user_moved ON public.planner_block_exceptions(user_id, moved_date) WHERE moved_date IS NOT NULL;

CREATE TABLE public.planner_log_templates (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  fields JSONB NOT NULL DEFAULT '[]',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT planner_log_templates_name_length CHECK (char_length(btrim(name)) BETWEEN 1 AND 80),
  CONSTRAINT planner_log_templates_fields_array CHECK (jsonb_typeof(fields) = 'array' AND jsonb_array_length(fields) <= 40)
);
CREATE UNIQUE INDEX planner_log_templates_user_name_unique ON public.planner_log_templates(user_id, lower(name));
CREATE INDEX planner_log_templates_user_updated ON public.planner_log_templates(user_id, updated_at DESC);

CREATE TABLE public.planner_log_weekday_defaults (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  weekday SMALLINT NOT NULL CHECK (weekday BETWEEN 0 AND 6),
  template_id UUID NOT NULL REFERENCES public.planner_log_templates(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT planner_log_weekday_defaults_unique UNIQUE (user_id, weekday)
);
CREATE INDEX planner_log_weekday_defaults_template ON public.planner_log_weekday_defaults(template_id);

CREATE TABLE public.planner_day_logs (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  log_date DATE NOT NULL,
  template_id UUID REFERENCES public.planner_log_templates(id) ON DELETE SET NULL,
  template_name TEXT NOT NULL,
  template_snapshot JSONB NOT NULL,
  values JSONB NOT NULL DEFAULT '{}',
  is_private BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT planner_day_logs_unique UNIQUE (user_id, log_date),
  CONSTRAINT planner_day_logs_template_name CHECK (char_length(btrim(template_name)) BETWEEN 1 AND 80),
  CONSTRAINT planner_day_logs_snapshot_array CHECK (jsonb_typeof(template_snapshot) = 'array' AND jsonb_array_length(template_snapshot) <= 40),
  CONSTRAINT planner_day_logs_values_object CHECK (jsonb_typeof(values) = 'object')
);
CREATE INDEX planner_day_logs_user_date ON public.planner_day_logs(user_id, log_date DESC);

ALTER TABLE public.planner_calendars ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.planner_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.planner_event_exceptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.planner_blocks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.planner_block_exceptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.planner_log_templates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.planner_log_weekday_defaults ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.planner_day_logs ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users manage own planner calendars" ON public.planner_calendars FOR ALL TO authenticated
  USING ((SELECT auth.uid()) = user_id) WITH CHECK ((SELECT auth.uid()) = user_id);
CREATE POLICY "Users manage own planner events" ON public.planner_events FOR ALL TO authenticated
  USING ((SELECT auth.uid()) = user_id)
  WITH CHECK ((SELECT auth.uid()) = user_id AND EXISTS (
    SELECT 1 FROM public.planner_calendars calendar
    WHERE calendar.id = planner_events.calendar_id AND calendar.user_id = (SELECT auth.uid())
  ));
CREATE POLICY "Users manage own planner event exceptions" ON public.planner_event_exceptions FOR ALL TO authenticated
  USING ((SELECT auth.uid()) = user_id)
  WITH CHECK ((SELECT auth.uid()) = user_id AND EXISTS (
    SELECT 1 FROM public.planner_events event
    WHERE event.id = planner_event_exceptions.event_id AND event.user_id = (SELECT auth.uid())
  ));
CREATE POLICY "Users manage own planner blocks" ON public.planner_blocks FOR ALL TO authenticated
  USING ((SELECT auth.uid()) = user_id)
  WITH CHECK (
    (SELECT auth.uid()) = user_id
    AND (task_id IS NULL OR EXISTS (SELECT 1 FROM public.day_tasks task WHERE task.id = task_id AND task.user_id = (SELECT auth.uid())))
    AND (habit_id IS NULL OR EXISTS (SELECT 1 FROM public.habits habit WHERE habit.id = habit_id AND habit.user_id = (SELECT auth.uid())))
  );
CREATE POLICY "Users manage own planner block exceptions" ON public.planner_block_exceptions FOR ALL TO authenticated
  USING ((SELECT auth.uid()) = user_id)
  WITH CHECK ((SELECT auth.uid()) = user_id AND EXISTS (
    SELECT 1 FROM public.planner_blocks block
    WHERE block.id = planner_block_exceptions.block_id AND block.user_id = (SELECT auth.uid())
  ));
CREATE POLICY "Users manage own planner log templates" ON public.planner_log_templates FOR ALL TO authenticated
  USING ((SELECT auth.uid()) = user_id) WITH CHECK ((SELECT auth.uid()) = user_id);
CREATE POLICY "Users manage own planner weekday defaults" ON public.planner_log_weekday_defaults FOR ALL TO authenticated
  USING ((SELECT auth.uid()) = user_id)
  WITH CHECK ((SELECT auth.uid()) = user_id AND EXISTS (
    SELECT 1 FROM public.planner_log_templates template
    WHERE template.id = planner_log_weekday_defaults.template_id AND template.user_id = (SELECT auth.uid())
  ));
CREATE POLICY "Users manage own planner day logs" ON public.planner_day_logs FOR ALL TO authenticated
  USING ((SELECT auth.uid()) = user_id)
  WITH CHECK (
    (SELECT auth.uid()) = user_id
    AND (template_id IS NULL OR EXISTS (SELECT 1 FROM public.planner_log_templates template WHERE template.id = template_id AND template.user_id = (SELECT auth.uid())))
  );

CREATE OR REPLACE FUNCTION public.planner_choose_default_calendar()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  IF NEW.is_default THEN
    UPDATE public.planner_calendars SET is_default = FALSE
    WHERE user_id = NEW.user_id AND id <> NEW.id AND is_default;
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER planner_choose_default_calendar_before_write
  BEFORE INSERT OR UPDATE OF is_default ON public.planner_calendars
  FOR EACH ROW WHEN (NEW.is_default)
  EXECUTE FUNCTION public.planner_choose_default_calendar();

CREATE OR REPLACE FUNCTION public.planner_repair_default_calendar()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  IF OLD.is_default THEN
    UPDATE public.planner_calendars SET is_default = TRUE
    WHERE id = (
      SELECT id FROM public.planner_calendars
      WHERE user_id = OLD.user_id ORDER BY position, created_at LIMIT 1
    );
  END IF;
  RETURN OLD;
END;
$$;
CREATE TRIGGER planner_repair_default_calendar_after_delete
  AFTER DELETE ON public.planner_calendars FOR EACH ROW
  EXECUTE FUNCTION public.planner_repair_default_calendar();

CREATE OR REPLACE FUNCTION public.seed_planner_defaults(target_user_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  daily_log_template_id UUID;
BEGIN
  INSERT INTO public.planner_calendars (user_id, name, color_token, position, is_default)
  VALUES (target_user_id, 'Personal', 'sage', 0, TRUE)
  ON CONFLICT DO NOTHING;

  INSERT INTO public.planner_log_templates (user_id, name, fields)
  VALUES (
    target_user_id,
    'Daily log',
    '[{"id":"weather","label":"Weather","type":"short_text"},{"id":"meals","label":"Meals","type":"long_text"},{"id":"mood","label":"Mood","type":"rating"},{"id":"sleep","label":"Sleep (hours)","type":"number"},{"id":"reflection","label":"Reflection","type":"long_text"}]'::JSONB
  )
  ON CONFLICT DO NOTHING;

  SELECT id INTO daily_log_template_id FROM public.planner_log_templates
  WHERE user_id = target_user_id AND lower(name) = 'daily log';

  INSERT INTO public.planner_log_weekday_defaults (user_id, weekday, template_id)
  SELECT target_user_id, weekday, daily_log_template_id FROM generate_series(0, 6) weekday
  ON CONFLICT (user_id, weekday) DO NOTHING;
END;
$$;

CREATE OR REPLACE FUNCTION public.seed_planner_defaults_for_profile()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  PERFORM public.seed_planner_defaults(NEW.id);
  RETURN NEW;
END;
$$;
CREATE TRIGGER seed_planner_defaults_after_profile
  AFTER INSERT ON public.profiles FOR EACH ROW
  EXECUTE FUNCTION public.seed_planner_defaults_for_profile();

SELECT public.seed_planner_defaults(id) FROM public.profiles;

CREATE TRIGGER planner_calendars_updated_at BEFORE UPDATE ON public.planner_calendars FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
CREATE TRIGGER planner_events_updated_at BEFORE UPDATE ON public.planner_events FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
CREATE TRIGGER planner_event_exceptions_updated_at BEFORE UPDATE ON public.planner_event_exceptions FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
CREATE TRIGGER planner_blocks_updated_at BEFORE UPDATE ON public.planner_blocks FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
CREATE TRIGGER planner_block_exceptions_updated_at BEFORE UPDATE ON public.planner_block_exceptions FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
CREATE TRIGGER planner_log_templates_updated_at BEFORE UPDATE ON public.planner_log_templates FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
CREATE TRIGGER planner_log_weekday_defaults_updated_at BEFORE UPDATE ON public.planner_log_weekday_defaults FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
CREATE TRIGGER planner_day_logs_updated_at BEFORE UPDATE ON public.planner_day_logs FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

REVOKE ALL PRIVILEGES ON public.planner_calendars, public.planner_events, public.planner_event_exceptions,
  public.planner_blocks, public.planner_block_exceptions, public.planner_log_templates,
  public.planner_log_weekday_defaults, public.planner_day_logs FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.planner_calendars, public.planner_events, public.planner_event_exceptions,
  public.planner_blocks, public.planner_block_exceptions, public.planner_log_templates,
  public.planner_log_weekday_defaults, public.planner_day_logs TO authenticated;

REVOKE ALL ON FUNCTION public.planner_choose_default_calendar() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.planner_repair_default_calendar() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.seed_planner_defaults(UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.seed_planner_defaults_for_profile() FROM PUBLIC, anon, authenticated;

COMMENT ON COLUMN public.planner_events.start_time IS 'Profile-local wall time; intentionally unaffected by profile timezone changes.';
COMMENT ON COLUMN public.planner_events.recurrence IS 'Validated Planner V1 RFC 5545-shaped recurrence subset.';
COMMENT ON TABLE public.planner_day_logs IS 'Template snapshots preserve historical field shape after templates change.';

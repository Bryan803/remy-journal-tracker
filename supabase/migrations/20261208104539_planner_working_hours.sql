-- Planner: per-user working hours (one window for every day) and the opt-in auto-resolve preference.
-- Additive only. Constant defaults make ADD COLUMN a catalog-only change, and every existing profile receives
-- 07:00-22:00 with auto-resolve off, which satisfies the new checks. Existing table-level grants and the
-- owner-only RLS policies on profiles already cover new columns, so no grant or policy changes are needed.

ALTER TABLE public.profiles
  ADD COLUMN planner_work_start TIME NOT NULL DEFAULT '07:00',
  ADD COLUMN planner_work_end TIME NOT NULL DEFAULT '22:00',
  ADD COLUMN planner_auto_resolve BOOLEAN NOT NULL DEFAULT FALSE,
  ADD CONSTRAINT profiles_planner_work_start_step CHECK (
    EXTRACT(SECOND FROM planner_work_start) = 0 AND EXTRACT(MINUTE FROM planner_work_start)::INTEGER % 5 = 0
  ),
  ADD CONSTRAINT profiles_planner_work_end_step CHECK (
    EXTRACT(SECOND FROM planner_work_end) = 0 AND EXTRACT(MINUTE FROM planner_work_end)::INTEGER % 5 = 0
  ),
  ADD CONSTRAINT profiles_planner_work_window CHECK (planner_work_end > planner_work_start);

COMMENT ON COLUMN public.profiles.planner_work_start IS
'Start of the daily Planner working window in the profile time zone, on a 5-minute mark.';
COMMENT ON COLUMN public.profiles.planner_work_end IS
'End of the daily Planner working window in the profile time zone, on a 5-minute mark and after the start.';
COMMENT ON COLUMN public.profiles.planner_auto_resolve IS
'When true, the Planner moves tasks and habits out of the way of events automatically.';

NOTIFY pgrst, 'reload schema';

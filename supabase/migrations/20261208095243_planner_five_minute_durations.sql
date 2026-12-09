-- Planner: durations move from 15-minute to 5-minute steps (minimum 5).
-- Blocks and block exceptions relax from 15..1440 step 15 to 5..1440 step 5; every existing row still passes.
-- Timed events relax the minimum from 15 to 5 and gain a 5-minute step (max 2880 unchanged); the all-day branch is
-- unchanged. ADD CONSTRAINT validates existing rows, so the migration aborts rather than accepting off-step data.

ALTER TABLE public.planner_blocks
  DROP CONSTRAINT planner_blocks_duration,
  ADD CONSTRAINT planner_blocks_duration CHECK (duration_minutes BETWEEN 5 AND 1440 AND duration_minutes % 5 = 0);

ALTER TABLE public.planner_block_exceptions
  DROP CONSTRAINT planner_block_exceptions_duration,
  ADD CONSTRAINT planner_block_exceptions_duration CHECK (
    duration_minutes IS NULL OR (duration_minutes BETWEEN 5 AND 1440 AND duration_minutes % 5 = 0)
  );

ALTER TABLE public.planner_events
  DROP CONSTRAINT planner_events_time_shape,
  ADD CONSTRAINT planner_events_time_shape CHECK (
    (is_all_day AND start_time IS NULL AND duration_minutes IS NULL AND all_day_duration_days BETWEEN 1 AND 366)
    OR
    (NOT is_all_day AND start_time IS NOT NULL AND duration_minutes BETWEEN 5 AND 2880 AND duration_minutes % 5 = 0 AND all_day_duration_days = 1)
  );

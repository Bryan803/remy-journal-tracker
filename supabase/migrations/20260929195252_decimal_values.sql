-- Applied as 20260929195252: widen integer values for decimal counts and tasks.
-- Type-widening only; existing CHECK constraints (>= 0, > 0, and the day_task type match) reference
-- the columns, not their type, so they carry over unchanged. `habits.increment_step` stays INTEGER.
-- No views in the public schema depend on these columns (verified before writing this migration),
-- so none need to be dropped and recreated.

ALTER TABLE public.habits
  ALTER COLUMN target_value TYPE NUMERIC(12,2) USING target_value::NUMERIC(12,2);

ALTER TABLE public.day_tasks
  ALTER COLUMN target_value TYPE NUMERIC(12,2) USING target_value::NUMERIC(12,2),
  ALTER COLUMN current_value TYPE NUMERIC(12,2) USING current_value::NUMERIC(12,2);

ALTER TABLE public.day_task_states
  ALTER COLUMN current_value TYPE NUMERIC(12,2) USING current_value::NUMERIC(12,2);

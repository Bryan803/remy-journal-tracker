ALTER TYPE day_task_type ADD VALUE IF NOT EXISTS 'yes_no';

ALTER TABLE day_tasks
  DROP CONSTRAINT IF EXISTS day_task_values_match_type;

ALTER TABLE day_tasks
  ADD CONSTRAINT day_task_values_match_type CHECK (
    (type = 'time' AND target_value IS NULL AND current_value IS NULL AND target_unit IS NULL)
    OR (type = 'track' AND target_value IS NOT NULL AND current_value IS NOT NULL)
    OR (type = 'yes_no' AND target_value IS NULL AND current_value IS NULL AND target_unit IS NULL)
  );

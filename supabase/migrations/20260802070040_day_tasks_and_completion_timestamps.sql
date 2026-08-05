CREATE TYPE day_task_type AS ENUM ('time', 'track');

ALTER TABLE habit_completions
  ADD COLUMN submitted_at TIMESTAMPTZ,
  ADD COLUMN completed_at TIMESTAMPTZ;

UPDATE habit_completions
SET
  submitted_at = created_at,
  completed_at = CASE WHEN completed THEN created_at ELSE NULL END;

ALTER TABLE habit_completions
  ALTER COLUMN submitted_at SET NOT NULL,
  ALTER COLUMN submitted_at SET DEFAULT NOW();

CREATE TABLE day_tasks (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name TEXT NOT NULL CHECK (char_length(trim(name)) > 0),
  task_date DATE NOT NULL,
  type day_task_type NOT NULL,
  target_value INTEGER CHECK (target_value > 0),
  target_unit TEXT,
  current_value INTEGER CHECK (current_value >= 0),
  completed_time TIME,
  submitted_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT day_task_values_match_type CHECK (
    (type = 'time' AND target_value IS NULL AND current_value IS NULL AND target_unit IS NULL)
    OR (type = 'track' AND target_value IS NOT NULL AND current_value IS NOT NULL)
  )
);

CREATE INDEX idx_day_tasks_user_date ON day_tasks(user_id, task_date, created_at);

ALTER TABLE day_tasks ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can manage their own day tasks"
  ON day_tasks FOR ALL
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

CREATE TRIGGER update_day_tasks_updated_at
  BEFORE UPDATE ON day_tasks
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

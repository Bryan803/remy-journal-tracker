ALTER TYPE habit_type ADD VALUE IF NOT EXISTS 'time';

ALTER TABLE habit_completions
  ADD COLUMN completed_time TIME;

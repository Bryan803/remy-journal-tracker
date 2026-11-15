-- Backlog task fields: optional due date, tags and priority.
-- A CHECK constraint cannot contain a subquery, so per-element tag validation uses an
-- IMMUTABLE SQL function. Existing rows receive the defaults; RLS and grants are unchanged.

CREATE OR REPLACE FUNCTION public.task_tags_valid(tags TEXT[])
RETURNS BOOLEAN
LANGUAGE sql
IMMUTABLE
PARALLEL SAFE
SET search_path = ''
AS $$
  SELECT tags IS NOT NULL
    AND cardinality(tags) <= 10
    AND NOT EXISTS (
      SELECT 1 FROM unnest(tags) AS tag
      WHERE tag IS NULL OR char_length(tag) NOT BETWEEN 1 AND 32
    );
$$;

ALTER TABLE public.tasks
  ADD COLUMN due_date DATE,
  ADD COLUMN tags TEXT[] NOT NULL DEFAULT '{}',
  ADD COLUMN priority TEXT NOT NULL DEFAULT 'normal',
  ADD CONSTRAINT tasks_tags_valid CHECK (public.task_tags_valid(tags)),
  ADD CONSTRAINT tasks_priority_values CHECK (priority IN ('low', 'normal', 'high'));

COMMENT ON COLUMN public.tasks.due_date IS 'Optional due date for the backlog task.';
COMMENT ON COLUMN public.tasks.tags IS 'Up to 10 lowercase tags, each 1-32 characters.';
COMMENT ON COLUMN public.tasks.priority IS 'low, normal or high.';

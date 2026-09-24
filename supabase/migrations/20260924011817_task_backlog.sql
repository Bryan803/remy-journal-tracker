CREATE TABLE public.tasks (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  effort SMALLINT,
  rank INTEGER NOT NULL DEFAULT 0,
  is_manually_ranked BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT tasks_name_length CHECK (char_length(btrim(name)) BETWEEN 1 AND 200),
  CONSTRAINT tasks_effort_range CHECK (effort IS NULL OR effort BETWEEN 1 AND 5),
  CONSTRAINT tasks_rank_nonnegative CHECK (rank >= 0)
);

CREATE INDEX idx_tasks_user_rank ON public.tasks(user_id, rank, created_at);

ALTER TABLE public.tasks ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can manage their own backlog tasks"
  ON public.tasks FOR ALL TO authenticated
  USING ((SELECT auth.uid()) = user_id)
  WITH CHECK ((SELECT auth.uid()) = user_id);

CREATE TRIGGER update_tasks_updated_at
  BEFORE UPDATE ON public.tasks
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

REVOKE ALL PRIVILEGES ON public.tasks FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.tasks TO authenticated;

COMMENT ON TABLE public.tasks IS
  'Undated task backlog. Ranked separately from dated day_tasks.';
COMMENT ON COLUMN public.tasks.is_manually_ranked IS
  'Keeps this row in its current slot when automatic effort-and-age ordering is requested.';

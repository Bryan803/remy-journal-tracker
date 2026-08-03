-- Preserve explicit day-task moves so historical date views do not infer a
-- previous assignment from the mutable day_tasks.task_date column.
CREATE TABLE public.day_task_assignment_events (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  task_id UUID NOT NULL REFERENCES public.day_tasks(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  assigned_date DATE NOT NULL,
  effective_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_day_task_assignment_events_task_effective
  ON public.day_task_assignment_events(task_id, effective_at DESC);
CREATE INDEX idx_day_task_assignment_events_user_date
  ON public.day_task_assignment_events(user_id, assigned_date, effective_at DESC);

ALTER TABLE public.day_task_assignment_events ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Users can manage their own day task assignment history"
  ON public.day_task_assignment_events FOR ALL
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

-- Seed current ownership for existing rows. This does not fabricate older moves.
INSERT INTO public.day_task_assignment_events (task_id, user_id, assigned_date, effective_at)
SELECT id, user_id, task_date, created_at FROM public.day_tasks;

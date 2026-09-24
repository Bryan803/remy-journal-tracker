ALTER TABLE public.habits
ADD COLUMN increment_step integer CHECK (increment_step BETWEEN 1 AND 10000);

COMMENT ON COLUMN public.habits.increment_step IS 'Count habit button increment; null uses one.';

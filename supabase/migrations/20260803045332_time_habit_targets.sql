ALTER TABLE public.habits
ADD COLUMN IF NOT EXISTS target_time TIME;

COMMENT ON COLUMN public.habits.target_time IS
'Target clock time for time-type habits. New time habits require this value in the application.';

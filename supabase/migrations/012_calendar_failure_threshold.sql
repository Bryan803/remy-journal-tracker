ALTER TABLE public.profiles
ADD COLUMN IF NOT EXISTS calendar_failure_threshold SMALLINT NOT NULL DEFAULT 65
CHECK (calendar_failure_threshold BETWEEN 1 AND 100);

COMMENT ON COLUMN public.profiles.calendar_failure_threshold IS
'Completion percentage below which a past calendar day is shown as failed.';

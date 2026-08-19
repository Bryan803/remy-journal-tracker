-- Neutral tracker habits: either explicit answer records that the habit was logged.
ALTER TYPE public.habit_type ADD VALUE IF NOT EXISTS 'tracker';

ALTER TABLE public.habits
  ADD COLUMN IF NOT EXISTS tracker_positive_label TEXT NOT NULL DEFAULT 'Yes',
  ADD COLUMN IF NOT EXISTS tracker_negative_label TEXT NOT NULL DEFAULT 'No';

ALTER TABLE public.habits
  ADD CONSTRAINT habits_tracker_positive_label_not_blank
    CHECK (btrim(tracker_positive_label) <> ''),
  ADD CONSTRAINT habits_tracker_negative_label_not_blank
    CHECK (btrim(tracker_negative_label) <> '');

ALTER TABLE public.habit_completions
  ADD COLUMN IF NOT EXISTS tracker_response BOOLEAN;

COMMENT ON COLUMN public.habits.tracker_positive_label IS
  'Custom positive response label for neutral tracker habits.';
COMMENT ON COLUMN public.habits.tracker_negative_label IS
  'Custom negative response label for neutral tracker habits.';
COMMENT ON COLUMN public.habit_completions.tracker_response IS
  'Explicit nullable tracker response. TRUE and FALSE are both logged; NULL is unanswered.';

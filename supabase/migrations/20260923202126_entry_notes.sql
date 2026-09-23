ALTER TABLE public.habit_completions
  ADD COLUMN note TEXT,
  ADD CONSTRAINT habit_completions_note_length
    CHECK (note IS NULL OR char_length(note) <= 600);

ALTER TABLE public.day_task_states
  ADD COLUMN note TEXT,
  ADD CONSTRAINT day_task_states_note_length
    CHECK (note IS NULL OR char_length(note) <= 600);

COMMENT ON COLUMN public.habit_completions.note IS
  'Optional note for this habit entry, limited to 600 characters.';
COMMENT ON COLUMN public.day_task_states.note IS
  'Optional note for this dated task state, limited to 600 characters.';

-- Reminders: allow negative reminder_offsets (minutes AFTER start, e.g. -30 = 30 minutes after).
-- Widens the allowed element range from 0..525600 to -1440..525600. Existing rows already satisfy it.

ALTER TABLE public.planner_events
  DROP CONSTRAINT planner_events_reminders,
  ADD CONSTRAINT planner_events_reminders CHECK (
    cardinality(reminder_offsets) <= 8 AND -1440 <= ALL(reminder_offsets) AND 525600 >= ALL(reminder_offsets)
  );

ALTER TABLE public.planner_blocks
  DROP CONSTRAINT planner_blocks_reminders,
  ADD CONSTRAINT planner_blocks_reminders CHECK (
    cardinality(reminder_offsets) <= 8 AND -1440 <= ALL(reminder_offsets) AND 525600 >= ALL(reminder_offsets)
  );

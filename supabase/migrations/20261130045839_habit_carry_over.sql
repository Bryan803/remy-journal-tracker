-- Carry-over for specific_days and every_x_days habits: a missed scheduled day stays open
-- until the next scheduled day, and a completion recorded for it after its date is marked late.
--
-- Additive: two new columns with defaults, no backfill. Existing habits keep carry-over off and
-- existing completions read as on time.
alter table public.habits
  add column if not exists carry_over boolean not null default false;

comment on column public.habits.carry_over is
  'When true, a missed specific_days or every_x_days occurrence stays open until the next scheduled day.';

alter table public.habit_completions
  add column if not exists completed_late boolean not null default false;

comment on column public.habit_completions.completed_late is
  'True when the completion was recorded after its scheduled date through carry-over.';

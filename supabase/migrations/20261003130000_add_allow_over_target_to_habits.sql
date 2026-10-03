-- Allow count and times-per-week habits to keep counting past their target and
-- display the overflow instead of capping the progress at the target value.
alter table public.habits
  add column if not exists allow_over_target boolean not null default false;

comment on column public.habits.allow_over_target is
  'When true, count and times_per_week habits keep counting past target_value and display the overflow instead of capping at target.';

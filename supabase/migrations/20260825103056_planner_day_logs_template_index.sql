create index if not exists planner_day_logs_template_idx
  on public.planner_day_logs (template_id)
  where template_id is not null;

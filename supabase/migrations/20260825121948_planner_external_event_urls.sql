alter table public.planner_external_events
  drop constraint planner_external_events_url;

alter table public.planner_external_events
  add constraint planner_external_events_url
  check (web_url is null or (char_length(web_url) <= 4000 and web_url ~ '^https://'));

-- Progress recorded on a day task ahead of its date (a planner tick on a future-dated task).
--
-- Additive: one new function, nothing else changes.
--
-- A day task is created with a blank state row on its own task_date. Progress recorded earlier
-- is a state on the earlier date, so once task_date arrives the blank row is the newest state and
-- the task reads as not done again. Like set_list_task_completed, the blank later states are
-- removed, and a task completed today ahead of its date is moved to today.

-- ---------------------------------------------------------------------------
-- Upsert the day task's state for p_state_date in one transaction. p_today is the owner's local
-- today. When the task is dated after p_state_date:
--   * the state records something (completed_at, completed_time, or current_value > 0): later
--     states holding no completion, time, value or note are deleted, so the new state carries
--     forward to task_date;
--   * additionally, when p_state_date is p_today and the state completes the task by the locked
--     row's type (yes_no: completed_at; time: completed_time; track: current_value >= target,
--     target 1 when null), task_date becomes p_today (the assignment trigger records the move).
-- Otherwise (an untick, a zero value, or a task on or before p_state_date): plain upsert.
-- The note of an existing state row for p_state_date is kept.
-- Returns {"task": day_tasks row, "state": day_task_states row}.
create or replace function public.save_day_task_state(
  p_task_id uuid,
  p_state_date date,
  p_today date,
  p_current_value numeric,
  p_completed_time time,
  p_submitted_at timestamptz,
  p_completed_at timestamptz
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_day_task public.day_tasks;
  v_state public.day_task_states;
  v_completes boolean;
begin
  if v_uid is null then
    raise exception 'Not authenticated';
  end if;
  if p_task_id is null or p_state_date is null or p_today is null then
    raise exception 'Invalid request';
  end if;
  -- Any time zone's local date is within one day of the UTC date.
  if p_today not between (pg_catalog.now() at time zone 'UTC')::date - 1
                     and (pg_catalog.now() at time zone 'UTC')::date + 1 then
    raise exception 'Invalid date';
  end if;
  if p_state_date > p_today then
    raise exception 'Future dates are planning-only.';
  end if;

  select * into v_day_task from public.day_tasks
  where id = p_task_id and user_id = v_uid
  for update;
  if not found then
    raise exception 'Task not found';
  end if;

  if v_day_task.task_date > p_state_date
     and (p_completed_at is not null
          or p_completed_time is not null
          or coalesce(p_current_value, 0) > 0) then
    v_completes := case v_day_task.type
      when 'yes_no' then p_completed_at is not null
      when 'time' then p_completed_time is not null
      when 'track' then coalesce(p_current_value, 0) >= coalesce(v_day_task.target_value, 1)
      else false
    end;
    if p_state_date = p_today and v_completes then
      update public.day_tasks set task_date = p_state_date
      where id = v_day_task.id and user_id = v_uid
      returning * into v_day_task;
    end if;
    delete from public.day_task_states s
    where s.task_id = v_day_task.id
      and s.state_date > p_state_date
      and s.completed_at is null
      and s.completed_time is null
      and coalesce(s.current_value, 0) = 0
      and s.note is null;
  end if;

  insert into public.day_task_states (task_id, user_id, state_date, current_value, completed_time, submitted_at, completed_at)
  values (v_day_task.id, v_uid, p_state_date, p_current_value, p_completed_time, p_submitted_at, p_completed_at)
  on conflict (task_id, state_date)
  do update set
    current_value = excluded.current_value,
    completed_time = excluded.completed_time,
    submitted_at = excluded.submitted_at,
    completed_at = excluded.completed_at
  returning * into v_state;

  return pg_catalog.jsonb_build_object('task', pg_catalog.to_jsonb(v_day_task), 'state', pg_catalog.to_jsonb(v_state));
end;
$$;

revoke all on function public.save_day_task_state(uuid, date, date, numeric, time, timestamptz, timestamptz) from public, anon;
grant execute on function public.save_day_task_state(uuid, date, date, numeric, time, timestamptz, timestamptz) to authenticated;

-- Applied as 20260929212502: capture state before ON DELETE CASCADE removes it.
drop trigger day_tasks_record_deletion on public.day_tasks;
create trigger day_tasks_record_deletion before delete on public.day_tasks
for each row execute function public.record_day_task_deletion();

-- Narrow privileged boundary: only log/delete a caller-owned backlog item after its
-- caller-owned day task exists. The outer promotion remains SECURITY INVOKER.
create or replace function public.finish_backlog_promotion(p_task_id uuid, p_day_task_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare t public.tasks; d public.day_tasks; previous_skip text;
begin
  if auth.uid() is null then raise exception 'Not authenticated'; end if;
  select * into t from public.tasks where id=p_task_id and user_id=auth.uid() for update;
  if not found then raise exception 'Task not found'; end if;
  select * into d from public.day_tasks where id=p_day_task_id and user_id=auth.uid() and name=t.name;
  if not found then raise exception 'Day task not found'; end if;
  insert into public.task_history(user_id,source,action,name,snapshot,moved_to_date)
  values(t.user_id,'backlog','moved',t.name,to_jsonb(t),d.task_date);
  previous_skip := current_setting('remy.skip_history',true);
  perform set_config('remy.skip_history','on',true);
  delete from public.tasks where id=t.id and user_id=auth.uid();
  perform set_config('remy.skip_history',coalesce(previous_skip,'off'),true);
end $$;
revoke all on function public.finish_backlog_promotion(uuid,uuid) from public,anon;
grant execute on function public.finish_backlog_promotion(uuid,uuid) to authenticated;

create or replace function public.promote_backlog_task(
  p_task_id uuid,
  p_task_date date,
  p_type public.day_task_type,
  p_target_value numeric default null,
  p_target_unit text default null
)
returns public.day_tasks
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_task public.tasks;
  v_day_task public.day_tasks;
  v_target_value numeric;
  v_target_unit text;
begin
  if v_uid is null then
    raise exception 'Not authenticated';
  end if;
  select * into v_task from public.tasks where id = p_task_id and user_id = v_uid for update;
  if not found then
    raise exception 'Task not found';
  end if;

  if p_type = 'track' then
    v_target_value := round(coalesce(p_target_value, 0), 2);
    if v_target_value <= 0 then
      raise exception 'Tracking tasks need a positive target';
    end if;
    v_target_unit := coalesce(nullif(btrim(p_target_unit), ''), 'times');
  else
    v_target_value := null;
    v_target_unit := null;
  end if;

  insert into public.day_tasks (user_id, name, task_date, type, target_value, target_unit, current_value)
  values (v_uid, v_task.name, p_task_date, p_type, v_target_value, v_target_unit,
          case when p_type = 'track' then 0 else null end)
  returning * into v_day_task;

  insert into public.day_task_states (task_id, user_id, state_date, current_value)
  values (v_day_task.id, v_uid, p_task_date, case when p_type = 'track' then 0 else null end);

  perform public.finish_backlog_promotion(p_task_id, v_day_task.id);

  return v_day_task;
end;
$$;


create or replace function public.restore_task_history(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_row public.task_history;
  v_next_rank integer;
  v_task jsonb;
  v_state jsonb;
  v_new_task_id uuid;
begin
  if v_uid is null then
    raise exception 'Not authenticated';
  end if;
  select * into v_row from public.task_history where id = p_id and user_id = v_uid for update;
  if not found then
    raise exception 'History entry not found';
  end if;
  if v_row.action <> 'deleted' then
    raise exception 'Only deleted items can be restored';
  end if;


  if v_row.source = 'backlog' then
    select coalesce(max(rank), -1) + 1 into v_next_rank from public.tasks where user_id = v_uid;
    insert into public.tasks (user_id, name, effort, rank)
    values (
      v_uid,
      v_row.name,
      nullif(v_row.snapshot->>'effort', '')::smallint,
      v_next_rank
    );
  else
    v_task := v_row.snapshot->'task';
    v_state := v_row.snapshot->'latest_state';
    insert into public.day_tasks (user_id, name, task_date, type, target_value, target_unit, current_value, completed_time, submitted_at, completed_at)
    values (
      v_uid,
      v_task->>'name',
      (v_task->>'task_date')::date,
      (v_task->>'type')::public.day_task_type,
      nullif(v_task->>'target_value', '')::numeric,
      nullif(v_task->>'target_unit', ''),
      nullif(v_task->>'current_value', '')::numeric,
      nullif(v_task->>'completed_time', '')::time,
      nullif(v_task->>'submitted_at', '')::timestamptz,
      nullif(v_task->>'completed_at', '')::timestamptz
    )
    returning id into v_new_task_id;

    insert into public.day_task_states (task_id, user_id, state_date, current_value, completed_time, submitted_at, completed_at, note)
    values (
      v_new_task_id,
      v_uid,
      coalesce((v_state->>'state_date')::date, (v_task->>'task_date')::date),
      nullif(coalesce(v_state->>'current_value', v_task->>'current_value'), '')::numeric,
      nullif(v_state->>'completed_time', '')::time,
      nullif(v_state->>'submitted_at', '')::timestamptz,
      nullif(v_state->>'completed_at', '')::timestamptz,
      nullif(v_state->>'note', '')
    );
  end if;

  delete from public.task_history where id = p_id and user_id = v_uid;
end;
$$;


-- pg_cron is available on the connected project; only the scheduler may purge globally.
create extension if not exists pg_cron;
create or replace function public.purge_expired_task_history()
returns void language sql security definer set search_path = '' as $$
  delete from public.task_history where created_at < now() - interval '30 days';
$$;
revoke all on function public.purge_expired_task_history() from public,anon,authenticated;
select cron.schedule('remy-task-history-purge','0 3 * * *','select public.purge_expired_task_history()');

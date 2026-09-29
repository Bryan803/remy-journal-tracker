-- Applied as 20260929210749: records deleted and moved backlog/day tasks so they can be
-- reviewed, restored (deletions only), and auto-purged after 30 days.
--
-- History rows are never inserted directly by the app: RLS grants SELECT/DELETE on own rows only.
-- Writes happen exclusively through the SECURITY DEFINER trigger/RPC functions below, each of which
-- verifies ownership against auth.uid() and pins search_path to prevent hijacking. This matches the
-- project's existing hardened-RPC convention (privacy PIN functions).

create table if not exists public.task_history (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users on delete cascade,
  source text not null check (source in ('backlog', 'day_task')),
  action text not null check (action in ('deleted', 'moved')),
  name text not null,
  snapshot jsonb not null,
  original_date date,
  moved_to_date date,
  created_at timestamptz not null default now()
);

create index if not exists task_history_user_created_idx
  on public.task_history (user_id, created_at desc);

alter table public.task_history enable row level security;

-- Owners may read and delete (restore/purge/clear) their own history. No INSERT/UPDATE policy:
-- rows are only written by the SECURITY DEFINER functions in this migration.
drop policy if exists task_history_select_own on public.task_history;
create policy task_history_select_own on public.task_history
  for select to authenticated using (user_id = (select auth.uid()));

drop policy if exists task_history_delete_own on public.task_history;
create policy task_history_delete_own on public.task_history
  for delete to authenticated using (user_id = (select auth.uid()));

-- Lock down table grants: authenticated may select/delete; the functions run as owner.
revoke all on public.task_history from anon, authenticated;
grant select, delete on public.task_history to authenticated;

-- ---------------------------------------------------------------------------
-- AFTER DELETE trigger: record a backlog task deletion.
create or replace function public.record_backlog_task_deletion()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if current_setting('remy.skip_history', true) = 'on' then
    return old;
  end if;
  insert into public.task_history (user_id, source, action, name, snapshot)
  values (old.user_id, 'backlog', 'deleted', old.name, to_jsonb(old));
  return old;
end;
$$;

drop trigger if exists tasks_record_deletion on public.tasks;
create trigger tasks_record_deletion
  after delete on public.tasks
  for each row execute function public.record_backlog_task_deletion();

-- AFTER DELETE trigger: record a day-task deletion, snapshotting its latest state row.
create or replace function public.record_day_task_deletion()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  latest_state jsonb;
begin
  if current_setting('remy.skip_history', true) = 'on' then
    return old;
  end if;
  select to_jsonb(s) into latest_state
  from public.day_task_states s
  where s.task_id = old.id
  order by s.state_date desc
  limit 1;
  insert into public.task_history (user_id, source, action, name, snapshot, original_date)
  values (
    old.user_id, 'day_task', 'deleted', old.name,
    jsonb_build_object('task', to_jsonb(old), 'latest_state', latest_state),
    old.task_date
  );
  return old;
end;
$$;

drop trigger if exists day_tasks_record_deletion on public.day_tasks;
create trigger day_tasks_record_deletion
  after delete on public.day_tasks
  for each row execute function public.record_day_task_deletion();

-- ---------------------------------------------------------------------------
-- Atomic promote: create the day task + its initial state, log a 'moved' history row, and delete
-- the backlog task, all in one transaction. The delete's history trigger is suppressed so a promote
-- never also records a 'deleted' row.
create or replace function public.promote_backlog_task(
  p_task_id uuid,
  p_task_date date,
  p_type public.day_task_type,
  p_target_value numeric default null,
  p_target_unit text default null
)
returns public.day_tasks
language plpgsql
security definer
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
  select * into v_task from public.tasks where id = p_task_id and user_id = v_uid;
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

  insert into public.task_history (user_id, source, action, name, snapshot, original_date, moved_to_date)
  values (v_uid, 'backlog', 'moved', v_task.name, to_jsonb(v_task), null, p_task_date);

  -- Suppress the deletion-history trigger for this transaction only.
  perform set_config('remy.skip_history', 'on', true);
  delete from public.tasks where id = p_task_id and user_id = v_uid;
  perform set_config('remy.skip_history', 'off', true);

  return v_day_task;
end;
$$;

-- ---------------------------------------------------------------------------
-- Restore a deleted item from history. Backlog deletions reinsert at the end of the backlog;
-- day-task deletions reinsert the task with its original date/type/target plus its latest state.
-- 'moved' rows are not restorable. The history row is removed on success.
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
  select * into v_row from public.task_history where id = p_id and user_id = v_uid;
  if not found then
    raise exception 'History entry not found';
  end if;
  if v_row.action <> 'deleted' then
    raise exception 'Only deleted items can be restored';
  end if;

  perform set_config('remy.skip_history', 'on', true);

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

  perform set_config('remy.skip_history', 'off', true);
  delete from public.task_history where id = p_id and user_id = v_uid;
end;
$$;

-- ---------------------------------------------------------------------------
-- Purge the caller's history rows older than 30 days.
create or replace function public.purge_task_history()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_deleted integer;
begin
  if v_uid is null then
    raise exception 'Not authenticated';
  end if;
  delete from public.task_history
  where user_id = v_uid and created_at < now() - interval '30 days';
  get diagnostics v_deleted = row_count;
  return v_deleted;
end;
$$;

-- ---------------------------------------------------------------------------
-- Import history rows (Task 27). Inserts caller-owned rows, skipping ids that already exist.
create or replace function public.import_task_history(p_rows jsonb)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_row jsonb;
  v_inserted integer := 0;
begin
  if v_uid is null then
    raise exception 'Not authenticated';
  end if;
  if jsonb_typeof(p_rows) <> 'array' then
    raise exception 'Import payload must be an array';
  end if;
  if jsonb_array_length(p_rows) > 2000 then
    raise exception 'Import is limited to 2000 history rows';
  end if;
  for v_row in select * from jsonb_array_elements(p_rows)
  loop
    if (v_row->>'source') not in ('backlog', 'day_task') then continue; end if;
    if (v_row->>'action') not in ('deleted', 'moved') then continue; end if;
    if (v_row->>'id') is not null
       and exists (select 1 from public.task_history where id = (v_row->>'id')::uuid) then
      continue;
    end if;
    insert into public.task_history (id, user_id, source, action, name, snapshot, original_date, moved_to_date, created_at)
    values (
      coalesce(nullif(v_row->>'id', '')::uuid, gen_random_uuid()),
      v_uid,
      v_row->>'source',
      v_row->>'action',
      coalesce(v_row->>'name', 'Untitled'),
      coalesce(v_row->'snapshot', '{}'::jsonb),
      nullif(v_row->>'original_date', '')::date,
      nullif(v_row->>'moved_to_date', '')::date,
      coalesce(nullif(v_row->>'created_at', '')::timestamptz, now())
    );
    v_inserted := v_inserted + 1;
  end loop;
  return v_inserted;
end;
$$;

-- Function execution grants: authenticated only (no anon). Triggers run automatically.
revoke all on function public.record_backlog_task_deletion() from public, anon, authenticated;
revoke all on function public.record_day_task_deletion() from public, anon, authenticated;
revoke all on function public.promote_backlog_task(uuid, date, public.day_task_type, numeric, text) from public, anon;
revoke all on function public.restore_task_history(uuid) from public, anon;
revoke all on function public.purge_task_history() from public, anon;
revoke all on function public.import_task_history(jsonb) from public, anon;
grant execute on function public.promote_backlog_task(uuid, date, public.day_task_type, numeric, text) to authenticated;
grant execute on function public.restore_task_history(uuid) to authenticated;
grant execute on function public.purge_task_history() to authenticated;
grant execute on function public.import_task_history(jsonb) to authenticated;

comment on table public.task_history is 'Deleted and moved backlog/day tasks. Written only by SECURITY DEFINER triggers/RPCs; auto-purged after 30 days.';

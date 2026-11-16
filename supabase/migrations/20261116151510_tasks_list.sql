-- Tasks list: notes, completion, checklist items, and links from list tasks to scheduled day tasks.
--
-- Backward compatible with the deployed app: additive columns/tables/functions only.
-- promote_backlog_task is untouched. `rank` keeps its ascending meaning; the only change is that
-- the non-negative check is dropped so new tasks can be placed above existing ones (min(rank) - 1).
--
-- Done-ness model:
--   * an unlinked list task is done when tasks.completed_at is set;
--   * a linked list task (day_tasks.source_task_id = tasks.id) is done when its day task is
--     complete, derived from day_task_states with the app's existing rules;
--   * deleting a completed linked day task copies the completion moment into tasks.completed_at
--     so the list task stays done; deleting an incomplete one simply unlinks it.

-- ---------------------------------------------------------------------------
-- tasks: note, completed_at, rank check
alter table public.tasks
  add column if not exists note text,
  add column if not exists completed_at timestamptz;

alter table public.tasks drop constraint if exists tasks_note_length;
alter table public.tasks
  add constraint tasks_note_length
  check (note is null or char_length(btrim(note)) between 1 and 2000);

alter table public.tasks drop constraint if exists tasks_rank_nonnegative;

create index if not exists idx_tasks_user_completed
  on public.tasks (user_id, completed_at);

comment on column public.tasks.note is 'Optional free-text note, 1-2000 characters after trim.';
comment on column public.tasks.completed_at is
  'Done moment for an unlinked list task, or for a list task whose completed day task was deleted. '
  'Linked tasks derive done-ness from their day task instead.';
comment on column public.tasks.rank is
  'Ascending list order. May be negative: new tasks are placed above existing ones.';

-- ---------------------------------------------------------------------------
-- day_tasks.source_task_id: one scheduled day task per list task
alter table public.day_tasks
  add column if not exists source_task_id uuid references public.tasks (id) on delete cascade;

create unique index if not exists day_tasks_source_task_id_key
  on public.day_tasks (source_task_id)
  where source_task_id is not null;

comment on column public.day_tasks.source_task_id is
  'List task this day task was scheduled from. Unique: a list task is scheduled on one day at a time.';

-- A day task may only link to a list task owned by the same user. FK checks bypass RLS, so this
-- closes linking (and blocking) another user's task by id.
create or replace function public.check_day_task_source_task()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if new.source_task_id is not null
     and (tg_op = 'INSERT' or new.source_task_id is distinct from old.source_task_id) then
    if not exists (
      select 1 from public.tasks t
      where t.id = new.source_task_id and t.user_id = new.user_id
    ) then
      raise exception 'Linked task not found';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists day_tasks_check_source_task on public.day_tasks;
create trigger day_tasks_check_source_task
  before insert or update of source_task_id on public.day_tasks
  for each row execute function public.check_day_task_source_task();

-- ---------------------------------------------------------------------------
-- task_items: checklist sub-items of a list task
create table if not exists public.task_items (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  task_id uuid not null references public.tasks (id) on delete cascade,
  name text not null,
  is_done boolean not null default false,
  position integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint task_items_name_length check (char_length(btrim(name)) between 1 and 200)
);

create index if not exists idx_task_items_task_position on public.task_items (task_id, position);
create index if not exists idx_task_items_user on public.task_items (user_id);

alter table public.task_items enable row level security;

drop policy if exists "Users can manage their own task items" on public.task_items;
create policy "Users can manage their own task items"
  on public.task_items for all to authenticated
  using (
    (select auth.uid()) = user_id
    and exists (
      select 1 from public.tasks
      where tasks.id = task_items.task_id
        and tasks.user_id = (select auth.uid())
    )
  )
  with check (
    (select auth.uid()) = user_id
    and exists (
      select 1 from public.tasks
      where tasks.id = task_items.task_id
        and tasks.user_id = (select auth.uid())
    )
  );

revoke all privileges on public.task_items from anon, authenticated;
grant select, insert, update, delete on public.task_items to authenticated;

drop trigger if exists update_task_items_updated_at on public.task_items;
create trigger update_task_items_updated_at
  before update on public.task_items
  for each row execute function public.update_updated_at_column();

-- At most 50 items per task. The parent row lock serialises concurrent inserts for one task.
create or replace function public.enforce_task_items_limit()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and new.task_id = old.task_id then
    return new;
  end if;
  perform 1 from public.tasks t
  where t.id = new.task_id and t.user_id = new.user_id
  for no key update;
  if not found then
    raise exception 'Task not found';
  end if;
  if (select count(*) from public.task_items i where i.task_id = new.task_id) >= 50 then
    raise exception 'A task can have at most 50 items';
  end if;
  return new;
end;
$$;

drop trigger if exists task_items_enforce_limit on public.task_items;
create trigger task_items_enforce_limit
  before insert or update of task_id on public.task_items
  for each row execute function public.enforce_task_items_limit();

comment on table public.task_items is 'Checklist sub-items of a list task (max 50 per task).';

-- ---------------------------------------------------------------------------
-- Completion of a day task as of a date, using the app's rules on the latest state row on or
-- before that date (yes_no: completed_at; time: completed_time; track: current_value >= target).
-- Returns the completion moment, or null when incomplete. A null p_as_of means "today" in the
-- owner's profile time zone (UTC if the zone is missing or invalid).
create or replace function public.day_task_completed_at(p_day_task_id uuid, p_as_of date default null)
returns timestamptz
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  v_day public.day_tasks;
  v_state public.day_task_states;
  v_as_of date := p_as_of;
  v_tz text;
begin
  select * into v_day from public.day_tasks d where d.id = p_day_task_id;
  if not found then
    return null;
  end if;

  if v_as_of is null then
    select p.timezone into v_tz from public.profiles p where p.id = v_day.user_id;
    begin
      v_as_of := (pg_catalog.now() at time zone coalesce(v_tz, 'UTC'))::date;
    exception when others then
      v_as_of := (pg_catalog.now() at time zone 'UTC')::date;
    end;
  end if;

  select * into v_state
  from public.day_task_states s
  where s.task_id = v_day.id and s.state_date <= v_as_of
  order by s.state_date desc, s.updated_at desc
  limit 1;
  if not found then
    return null;
  end if;

  if (v_day.type = 'yes_no' and v_state.completed_at is not null)
     or (v_day.type = 'time' and v_state.completed_time is not null)
     or (v_day.type = 'track' and coalesce(v_state.current_value, 0) >= coalesce(v_day.target_value, 1)) then
    return coalesce(v_state.completed_at, v_state.submitted_at, pg_catalog.now());
  end if;
  return null;
end;
$$;

-- ---------------------------------------------------------------------------
-- Deleting a completed linked day task keeps its list task done. Skipped when history is
-- suppressed, which is how the list-task delete trigger removes its own day task.
create or replace function public.complete_source_task_on_day_task_delete()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_completed_at timestamptz;
begin
  if old.source_task_id is null or current_setting('remy.skip_history', true) = 'on' then
    return old;
  end if;
  v_completed_at := public.day_task_completed_at(old.id, null);
  if v_completed_at is not null then
    update public.tasks t
    set completed_at = coalesce(t.completed_at, v_completed_at)
    where t.id = old.source_task_id and t.user_id = old.user_id;
  end if;
  return old;
end;
$$;

drop trigger if exists day_tasks_complete_source_task on public.day_tasks;
create trigger day_tasks_complete_source_task
  before delete on public.day_tasks
  for each row execute function public.complete_source_task_on_day_task_delete();

-- ---------------------------------------------------------------------------
-- List-task deletion history. Now BEFORE DELETE so the snapshot includes checklist items and the
-- linked day task (with its latest state) before they cascade. The linked day task is removed
-- here with history suppressed, so one deletion writes exactly one task_history row.
create or replace function public.record_backlog_task_deletion()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_items jsonb;
  v_day_task jsonb;
  v_previous_skip text;
begin
  if coalesce(current_setting('remy.skip_history', true), '') <> 'on' then
    select coalesce(jsonb_agg(to_jsonb(i) order by i.position, i.created_at), '[]'::jsonb)
    into v_items
    from public.task_items i
    where i.task_id = old.id;

    select jsonb_build_object(
      'task', to_jsonb(d),
      'latest_state', (
        select to_jsonb(s) from public.day_task_states s
        where s.task_id = d.id
        order by s.state_date desc, s.updated_at desc
        limit 1
      )
    )
    into v_day_task
    from public.day_tasks d
    where d.source_task_id = old.id;

    insert into public.task_history (user_id, source, action, name, snapshot)
    values (
      old.user_id, 'backlog', 'deleted', old.name,
      to_jsonb(old) || jsonb_build_object('items', v_items, 'day_task', v_day_task)
    );
  end if;

  v_previous_skip := current_setting('remy.skip_history', true);
  perform set_config('remy.skip_history', 'on', true);
  delete from public.day_tasks d where d.source_task_id = old.id;
  perform set_config('remy.skip_history', coalesce(v_previous_skip, 'off'), true);

  return old;
end;
$$;

drop trigger if exists tasks_record_deletion on public.tasks;
create trigger tasks_record_deletion
  before delete on public.tasks
  for each row execute function public.record_backlog_task_deletion();

-- ---------------------------------------------------------------------------
-- Restore from history. Backlog snapshots now restore name, note, due date, tags, priority,
-- effort and checklist items; the task comes back unscheduled and open at the top of the list.
-- Snapshots written before this migration (no note/tags/items keys) still restore.
-- The day_task branch is unchanged.
create or replace function public.restore_task_history(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_row public.task_history;
  v_top_rank integer;
  v_task jsonb;
  v_state jsonb;
  v_new_task_id uuid;
  v_tags text[];
  v_note text;
  v_priority text;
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
    select coalesce(min(rank), 1) - 1 into v_top_rank from public.tasks where user_id = v_uid;

    v_tags := case
      when jsonb_typeof(v_row.snapshot->'tags') = 'array'
        then array(select jsonb_array_elements_text(v_row.snapshot->'tags'))
      else '{}'::text[]
    end;
    if not public.task_tags_valid(v_tags) then
      v_tags := '{}'::text[];
    end if;

    v_note := nullif(btrim(left(btrim(coalesce(v_row.snapshot->>'note', '')), 2000)), '');

    v_priority := case
      when v_row.snapshot->>'priority' in ('low', 'normal', 'high') then v_row.snapshot->>'priority'
      else 'normal'
    end;

    insert into public.tasks (user_id, name, effort, rank, note, due_date, tags, priority)
    values (
      v_uid,
      v_row.name,
      nullif(v_row.snapshot->>'effort', '')::smallint,
      v_top_rank,
      v_note,
      nullif(v_row.snapshot->>'due_date', '')::date,
      v_tags,
      v_priority
    )
    returning id into v_new_task_id;

    if jsonb_typeof(v_row.snapshot->'items') = 'array' then
      insert into public.task_items (user_id, task_id, name, is_done, position)
      select v_uid, v_new_task_id, e.item->>'name', coalesce(e.item->>'is_done', '') = 'true', (row_number() over (order by e.ord) - 1)::integer
      from jsonb_array_elements(v_row.snapshot->'items') with ordinality as e(item, ord)
      where jsonb_typeof(e.item) = 'object'
        and char_length(btrim(coalesce(e.item->>'name', ''))) between 1 and 200
      order by e.ord
      limit 50;
    end if;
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

-- ---------------------------------------------------------------------------
-- Schedule a list task onto a day: creates the linked day task and its initial state row.
-- Unlike promote_backlog_task, the list task is kept and no history is written.
create or replace function public.schedule_list_task(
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
  if p_task_date is null or p_type is null then
    raise exception 'Choose a date and type';
  end if;
  select * into v_task from public.tasks where id = p_task_id and user_id = v_uid for update;
  if not found then
    raise exception 'Task not found';
  end if;
  if v_task.completed_at is not null then
    raise exception 'Task already completed';
  end if;
  if exists (select 1 from public.day_tasks d where d.source_task_id = p_task_id) then
    raise exception 'Task already scheduled';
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

  insert into public.day_tasks (user_id, name, task_date, type, target_value, target_unit, current_value, source_task_id)
  values (v_uid, v_task.name, p_task_date, p_type, v_target_value, v_target_unit,
          case when p_type = 'track' then 0 else null end, p_task_id)
  returning * into v_day_task;

  insert into public.day_task_states (task_id, user_id, state_date, current_value)
  values (v_day_task.id, v_uid, p_task_date, case when p_type = 'track' then 0 else null end);

  return v_day_task;
end;
$$;

-- ---------------------------------------------------------------------------
-- Tick or un-tick a list task in one transaction.
--   Unlinked: set/clear tasks.completed_at.
--   Linked yes_no, completing: a future-dated day task is first moved to p_today (its blank
--     future state rows are removed so later dates do not show it as a carryover), then the
--     p_today state row is upserted as complete. Already complete as of p_today: no-op.
--   Linked yes_no, un-completing: clears completed_at/submitted_at on the latest state row on or
--     before p_today, if that row holds the completion.
--   Linked track/time: rejected; those are updated on the task's day.
create or replace function public.set_list_task_completed(p_task_id uuid, p_today date, p_completed boolean)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_day_task public.day_tasks;
  v_state public.day_task_states;
begin
  if v_uid is null then
    raise exception 'Not authenticated';
  end if;
  if p_today is null or p_completed is null then
    raise exception 'Invalid request';
  end if;
  -- Any time zone's local date is within one day of the UTC date.
  if p_today not between (pg_catalog.now() at time zone 'UTC')::date - 1
                     and (pg_catalog.now() at time zone 'UTC')::date + 1 then
    raise exception 'Invalid date';
  end if;

  perform 1 from public.tasks where id = p_task_id and user_id = v_uid for update;
  if not found then
    raise exception 'Task not found';
  end if;

  select * into v_day_task from public.day_tasks
  where source_task_id = p_task_id and user_id = v_uid
  for update;

  if not found then
    update public.tasks
    set completed_at = case when p_completed then coalesce(completed_at, pg_catalog.now()) else null end
    where id = p_task_id and user_id = v_uid;
    return;
  end if;

  if v_day_task.type <> 'yes_no' then
    raise exception 'Open this task on its day to update it';
  end if;

  if p_completed then
    if public.day_task_completed_at(v_day_task.id, p_today) is not null then
      return;
    end if;
    if v_day_task.task_date > p_today then
      update public.day_tasks set task_date = p_today where id = v_day_task.id and user_id = v_uid;
      delete from public.day_task_states s
      where s.task_id = v_day_task.id
        and s.state_date > p_today
        and s.completed_at is null
        and s.completed_time is null
        and s.note is null;
    end if;
    insert into public.day_task_states (task_id, user_id, state_date, current_value, completed_time, submitted_at, completed_at)
    values (v_day_task.id, v_uid, p_today, null, null, pg_catalog.now(), pg_catalog.now())
    on conflict (task_id, state_date)
    do update set submitted_at = excluded.submitted_at, completed_at = excluded.completed_at;
  else
    select * into v_state from public.day_task_states s
    where s.task_id = v_day_task.id and s.state_date <= p_today
    order by s.state_date desc, s.updated_at desc
    limit 1;
    if found and v_state.completed_at is not null then
      update public.day_task_states
      set completed_at = null, submitted_at = null
      where id = v_state.id;
    end if;
    -- A linked task never keeps its own completion; clear any stale value.
    update public.tasks set completed_at = null
    where id = p_task_id and user_id = v_uid and completed_at is not null;
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- Save the open list's order atomically. p_ordered_ids must be exactly the caller's open tasks:
-- completed_at is null and, when linked, the day task is not complete as of today (profile tz).
-- rank becomes the 0-based array position.
create or replace function public.reorder_list_tasks(p_ordered_ids uuid[])
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_open uuid[];
begin
  if v_uid is null then
    raise exception 'Not authenticated';
  end if;
  if p_ordered_ids is null or array_position(p_ordered_ids, null) is not null then
    raise exception 'Task order is out of date';
  end if;
  if cardinality(p_ordered_ids) <> (select count(distinct x) from unnest(p_ordered_ids) as x) then
    raise exception 'Task order contains duplicates';
  end if;

  select coalesce(array_agg(t.id), '{}'::uuid[]) into v_open
  from public.tasks t
  where t.user_id = v_uid
    and t.completed_at is null
    and not exists (
      select 1 from public.day_tasks d
      where d.source_task_id = t.id
        and public.day_task_completed_at(d.id, null) is not null
    );

  if cardinality(p_ordered_ids) <> cardinality(v_open)
     or exists (select unnest(p_ordered_ids) except select unnest(v_open)) then
    raise exception 'Task order is out of date';
  end if;

  update public.tasks t
  set rank = (o.ord - 1)::integer
  from unnest(p_ordered_ids) with ordinality as o(id, ord)
  where t.id = o.id
    and t.user_id = v_uid
    and t.rank is distinct from (o.ord - 1)::integer;
end;
$$;

-- ---------------------------------------------------------------------------
-- Execution grants: RPCs for signed-in users only; trigger functions not callable via the API.
revoke all on function public.check_day_task_source_task() from public, anon, authenticated;
revoke all on function public.enforce_task_items_limit() from public, anon, authenticated;
revoke all on function public.complete_source_task_on_day_task_delete() from public, anon, authenticated;
revoke all on function public.record_backlog_task_deletion() from public, anon, authenticated;

revoke all on function public.day_task_completed_at(uuid, date) from public, anon;
revoke all on function public.restore_task_history(uuid) from public, anon;
revoke all on function public.schedule_list_task(uuid, date, public.day_task_type, numeric, text) from public, anon;
revoke all on function public.set_list_task_completed(uuid, date, boolean) from public, anon;
revoke all on function public.reorder_list_tasks(uuid[]) from public, anon;

grant execute on function public.day_task_completed_at(uuid, date) to authenticated;
grant execute on function public.restore_task_history(uuid) to authenticated;
grant execute on function public.schedule_list_task(uuid, date, public.day_task_type, numeric, text) to authenticated;
grant execute on function public.set_list_task_completed(uuid, date, boolean) to authenticated;
grant execute on function public.reorder_list_tasks(uuid[]) to authenticated;

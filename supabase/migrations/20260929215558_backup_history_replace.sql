-- The history table intentionally has no INSERT/UPDATE grant. Replace a backup
-- chunk atomically using caller-scoped DELETE plus the existing import RPC.
create or replace function public.replace_task_history(p_rows jsonb)
returns integer language plpgsql security invoker set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
begin
  if v_uid is null then raise exception 'Not authenticated'; end if;
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) > 100 then
    raise exception 'Expected at most 100 history rows';
  end if;
  if exists (select 1 from jsonb_array_elements(p_rows) r
             where coalesce(r->>'source', '') not in ('backlog', 'day_task')
                or coalesce(r->>'action', '') not in ('deleted', 'moved')
                or nullif(r->>'id', '') is null) then
    raise exception 'Invalid history row';
  end if;
  delete from public.task_history h where h.user_id = v_uid
    and h.id in (select (r->>'id')::uuid from jsonb_array_elements(p_rows) r);
  return public.import_task_history(p_rows);
end;
$$;
revoke all on function public.replace_task_history(jsonb) from public, anon;
grant execute on function public.replace_task_history(jsonb) to authenticated;

'use server';

import { revalidatePath } from 'next/cache';
import { actionError } from '@/lib/action-error';
import { revalidateViews } from '@/lib/revalidate-views';
import { getClaimsClient } from '@/lib/auth/server-client';
import { selectAllPages } from '@/lib/supabase/paging';
import { parseTaskHistory } from '@/lib/tasks/history';
import type { DayTask, DayTaskState, Task, TaskHistory } from '@/types/database';

export type HistoryFilter = 'all' | 'deleted' | 'completed' | 'moved';
export type HistoryItem = Omit<TaskHistory, 'action'> & { action: 'deleted' | 'completed' | 'moved' };

export async function listTaskHistory({ filter = 'all' }: { filter?: HistoryFilter } = {}) {
  const { supabase, userId } = await getClaimsClient();
  if (!userId) return { data: null, error: new Error('Unauthorized') };
  const purged = await (supabase as any).rpc('purge_task_history');
  if (purged.error) return { data: null, error: purged.error };
  const since = new Date(Date.now() - 30 * 86400000).toISOString();
  const db = supabase as any;
  const history = await selectAllPages<TaskHistory>((from, to) => db.from('task_history').select('*').eq('user_id', userId).gte('created_at', since).order('created_at', { ascending: false }).order('id').range(from, to));
  if (history.error) return { data: null, error: history.error };
  const rows: HistoryItem[] = history.data;
  if (filter === 'all' || filter === 'completed') {
    const [states, dayTasks, listTasks] = await Promise.all([
      selectAllPages<DayTaskState>((from, to) => db.from('day_task_states').select('*').eq('user_id', userId).order('state_date', { ascending: false }).order('id').range(from, to)),
      selectAllPages<DayTask>((from, to) => db.from('day_tasks').select('*').eq('user_id', userId).order('id').range(from, to)),
      selectAllPages<Task>((from, to) => db.from('tasks').select('*').eq('user_id', userId).gte('completed_at', since).order('completed_at', { ascending: false }).order('id').range(from, to)),
    ]);
    if (states.error) return { data: null, error: states.error };
    if (dayTasks.error) return { data: null, error: dayTasks.error };
    if (listTasks.error) return { data: null, error: listTasks.error };
    const latest = new Map<string, DayTaskState>();
    for (const state of states.data) if (!latest.has(state.task_id)) latest.set(state.task_id, state);
    const linked = new Set<string>();
    for (const task of dayTasks.data) {
      if (task.source_task_id) linked.add(task.source_task_id);
      const state = latest.get(task.id);
      if (!state?.completed_at || state.completed_at < since) continue;
      rows.push({ id: task.id, user_id: userId, source: 'day_task', action: 'completed', name: task.name, snapshot: { task, latest_state: state }, original_date: state.state_date, moved_to_date: null, created_at: state.completed_at });
    }
    // A linked list task is done through its day task (listed above); its own completed_at is ignored.
    for (const task of listTasks.data) {
      if (!task.completed_at || linked.has(task.id)) continue;
      rows.push({ id: task.id, user_id: userId, source: 'backlog', action: 'completed', name: task.name, snapshot: { ...task }, original_date: null, moved_to_date: null, created_at: task.completed_at });
    }
  }
  return { data: rows.filter((row) => filter === 'all' || row.action === filter).sort((a, b) => b.created_at.localeCompare(a.created_at)), error: null };
}

export async function restoreTaskHistory(id: string) {
  const { supabase, userId } = await getClaimsClient();
  if (!userId) return { error: new Error('Unauthorized') };
  const result = await (supabase as any).rpc('restore_task_history', { p_id: id });
  if (!result.error) revalidateViews('tasks');
  return { error: result.error };
}

export async function purgeTaskHistory() {
  const { supabase, userId } = await getClaimsClient();
  if (!userId) return { error: new Error('Unauthorized') };
  const result = await (supabase as any).rpc('purge_task_history');
  if (!result.error) revalidatePath('/tasks/history');
  return result;
}

export async function importTaskHistory(text: string) {
  const { supabase, userId } = await getClaimsClient();
  if (!userId) return { error: new Error('Unauthorized'), data: null };
  let rows;
  try { rows = parseTaskHistory(text); } catch (error) { return { error: actionError(error), data: null }; }
  const result = await (supabase as any).rpc('import_task_history', { p_rows: rows });
  if (!result.error) revalidatePath('/tasks/history');
  return result;
}

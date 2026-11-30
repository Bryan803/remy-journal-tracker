'use server';

import { revalidatePath } from 'next/cache';
import { revalidateViews } from '@/lib/revalidate-views';
import { createClient } from '@/lib/supabase/server';
import { latestDayTaskState } from '@/lib/day-tasks/state';
import { parseTaskHistory } from '@/lib/tasks/history';
import type { DayTask, DayTaskState, TaskHistory } from '@/types/database';

export type HistoryFilter = 'all' | 'deleted' | 'completed' | 'moved';
export type HistoryItem = Omit<TaskHistory, 'action'> & { action: 'deleted' | 'completed' | 'moved' };

async function client() {
  const supabase = await createClient();
  const { data, error } = await supabase.auth.getClaims();
  return { supabase, userId: data?.claims.sub, error };
}

export async function listTaskHistory({ filter = 'all' }: { filter?: HistoryFilter } = {}) {
  const { supabase, userId, error } = await client();
  if (error || !userId) return { data: null, error: new Error('Unauthorized') };
  const purged = await (supabase as any).rpc('purge_task_history');
  if (purged.error) return { data: null, error: purged.error };
  const since = new Date(Date.now() - 30 * 86400000).toISOString();
  const history = await supabase.from('task_history').select('*').eq('user_id', userId).gte('created_at', since).order('created_at', { ascending: false });
  if (history.error) return { data: null, error: history.error };
  let rows: HistoryItem[] = (history.data ?? []) as TaskHistory[];
  if (filter === 'all' || filter === 'completed') {
    const states = await (supabase as any).from('day_task_states').select('*').eq('user_id', userId).order('state_date', { ascending: false });
    if (states.error) return { data: null, error: states.error };
    const latest = new Map<string, DayTaskState>();
    for (const state of (states.data ?? []) as DayTaskState[]) if (!latest.has(state.task_id)) latest.set(state.task_id, state);
    const ids = [...latest.values()].filter((s) => s.completed_at && s.completed_at >= since).map((s) => s.task_id);
    if (ids.length) {
      const tasks = await (supabase as any).from('day_tasks').select('*').eq('user_id', userId).in('id', ids);
      if (tasks.error) return { data: null, error: tasks.error };
      rows = rows.concat((tasks.data as DayTask[]).map((task) => {
        const state = latestDayTaskState(task.id, [latest.get(task.id)!], '9999-12-31')!;
        return { id: task.id, user_id: userId, source: 'day_task', action: 'completed', name: task.name, snapshot: { task, latest_state: state }, original_date: state.state_date, moved_to_date: null, created_at: state.completed_at! };
      }));
    }
  }
  return { data: rows.filter((row) => filter === 'all' || row.action === filter).sort((a, b) => b.created_at.localeCompare(a.created_at)), error: null };
}

export async function restoreTaskHistory(id: string) {
  const { supabase, userId, error } = await client();
  if (error || !userId) return { error: new Error('Unauthorized') };
  const result = await (supabase as any).rpc('restore_task_history', { p_id: id });
  if (!result.error) revalidateViews('tasks');
  return { error: result.error };
}

export async function purgeTaskHistory() {
  const { supabase, userId, error } = await client();
  if (error || !userId) return { error: new Error('Unauthorized') };
  const result = await (supabase as any).rpc('purge_task_history');
  if (!result.error) revalidatePath('/tasks/history');
  return result;
}

export async function importTaskHistory(text: string) {
  const { supabase, userId, error } = await client();
  if (error || !userId) return { error: new Error('Unauthorized'), data: null };
  let rows;
  try { rows = parseTaskHistory(text); } catch (error) { return { error: error as Error, data: null }; }
  const result = await (supabase as any).rpc('import_task_history', { p_rows: rows });
  if (!result.error) revalidatePath('/tasks/history');
  return result;
}

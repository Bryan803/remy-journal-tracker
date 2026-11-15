'use server';

import { revalidatePath } from 'next/cache';
import { createClient } from '@/lib/supabase/server';
import type { CreateDayTaskInput } from '@/actions/day-tasks';
import { assertDateKey } from '@/lib/calendar-date';
import { suggestTaskOrder } from '@/lib/tasks';
import { normalizeTags, TASK_PRIORITIES, type TaskPriority } from '@/lib/tasks/fields';
import type { DayTask, Task } from '@/types/database';

export interface TaskInput { name: string; effort?: number | null; due_date?: string | null; tags?: string[] | string; priority?: TaskPriority }

async function authenticatedClient() {
  const supabase = await createClient();
  const { data: claims, error } = await supabase.auth.getClaims();
  return { supabase, userId: claims?.claims.sub, error };
}

function validateTask(input: TaskInput) {
  const name = input.name.trim();
  const effort = input.effort == null ? null : Number(input.effort);
  if (!name || name.length > 200) throw new Error('Task names must be between 1 and 200 characters.');
  if (effort !== null && (!Number.isInteger(effort) || effort < 1 || effort > 5)) throw new Error('Effort must be a whole number from 1 to 5.');
  const priority = input.priority ?? 'normal';
  if (!TASK_PRIORITIES.includes(priority)) throw new Error('Priority must be low, normal or high.');
  const due_date = input.due_date || null;
  if (due_date !== null) {
    try { assertDateKey(due_date); } catch { throw new Error('Enter a valid due date.'); }
  }
  const tags = normalizeTags(input.tags ?? []);
  return { name, effort, due_date, tags, priority };
}

/** Update payload: validates like validateTask but keeps only the optional fields the caller sent (defaults are create-only). */
function validateTaskUpdate(input: TaskInput) {
  const { name, ...values } = validateTask(input);
  const optional = (Object.keys(values) as (keyof typeof values)[]).filter((key) => input[key] !== undefined);
  return { name, ...Object.fromEntries(optional.map((key) => [key, values[key]])) } as { name: string } & Partial<typeof values>;
}

function refreshTasks() {
  revalidatePath('/');
  revalidatePath('/tasks');
  revalidatePath('/tasks/history');
}

export async function createTask(input: TaskInput) {
  const { supabase, userId, error: authError } = await authenticatedClient();
  if (authError || !userId) return { data: null, error: new Error('Unauthorized') };
  let values;
  try { values = validateTask(input); } catch (error) { return { data: null, error: error as Error }; }
  const highest = await (supabase as any).from('tasks').select('rank').eq('user_id', userId).order('rank', { ascending: false }).limit(1).maybeSingle();
  if (highest.error) return { data: null, error: highest.error };
  const result = await (supabase as any).from('tasks').insert({ user_id: userId, ...values, rank: (highest.data?.rank ?? -1) + 1 }).select().single();
  if (!result.error) refreshTasks();
  return { data: result.data as Task | null, error: result.error };
}

export async function updateTask(taskId: string, input: TaskInput) {
  const { supabase, userId, error: authError } = await authenticatedClient();
  if (authError || !userId) return { data: null, error: new Error('Unauthorized') };
  let values;
  try { values = validateTaskUpdate(input); } catch (error) { return { data: null, error: error as Error }; }
  const result = await (supabase as any).from('tasks').update(values).eq('id', taskId).eq('user_id', userId).select().single();
  if (!result.error) refreshTasks();
  return { data: result.data as Task | null, error: result.error };
}

export async function deleteTask(taskId: string) {
  const { supabase, userId, error: authError } = await authenticatedClient();
  if (authError || !userId) return { error: new Error('Unauthorized') };
  const result = await (supabase as any).from('tasks').delete().eq('id', taskId).eq('user_id', userId);
  if (!result.error) refreshTasks();
  return result;
}

async function saveOrder(orderedIds: string[], manuallyRankedId?: string) {
  const { supabase, userId, error: authError } = await authenticatedClient();
  if (authError || !userId) return { data: null, error: new Error('Unauthorized') };
  if (orderedIds.length > 500 || new Set(orderedIds).size !== orderedIds.length) return { data: null, error: new Error('Invalid task order.') };
  const owned = await (supabase as any).from('tasks').select('*').eq('user_id', userId).order('rank').order('created_at');
  if (owned.error) return { data: null, error: owned.error };
  const rows = (owned.data ?? []) as Task[];
  if (rows.length !== orderedIds.length || rows.some((task) => !orderedIds.includes(task.id))) return { data: null, error: new Error('The backlog changed. Refresh and try again.') };
  const byId = new Map(rows.map((task) => [task.id, task]));
  const updates = await Promise.all(orderedIds.map((id, rank) => (supabase as any).from('tasks').update({ rank, ...(id === manuallyRankedId ? { is_manually_ranked: true } : {}) }).eq('id', id).eq('user_id', userId)));
  const failed = updates.find((result: { error?: unknown }) => result.error)?.error;
  if (failed) return { data: null, error: failed };
  refreshTasks();
  return { data: orderedIds.map((id, rank) => ({ ...byId.get(id)!, rank, ...(id === manuallyRankedId ? { is_manually_ranked: true } : {}) })), error: null };
}

export async function reorderTasks(orderedIds: string[], manuallyRankedId: string) {
  return saveOrder(orderedIds, manuallyRankedId);
}

export async function suggestTasks() {
  const { supabase, userId, error: authError } = await authenticatedClient();
  if (authError || !userId) return { data: null, error: new Error('Unauthorized') };
  const result = await (supabase as any).from('tasks').select('*').eq('user_id', userId).order('rank').order('created_at');
  if (result.error) return { data: null, error: result.error };
  return saveOrder(suggestTaskOrder((result.data ?? []) as Task[]).map((task) => task.id));
}

export async function promoteTask(taskId: string, input: Omit<CreateDayTaskInput, 'name'>) {
  const { supabase, userId, error: authError } = await authenticatedClient();
  if (authError || !userId) return { data: null, error: new Error('Unauthorized') };
  try {
    assertDateKey(input.taskDate);
    if (!['yes_no', 'track', 'time'].includes(input.type) || (input.type === 'track' && (!Number.isFinite(input.targetValue) || Number(input.targetValue) <= 0))) throw new Error('Enter a valid task type and positive target.');
  } catch (error) { return { data: null, error: error as Error }; }
  const result = await (supabase as any).rpc('promote_backlog_task', {
    p_task_id: taskId, p_task_date: input.taskDate, p_type: input.type,
    p_target_value: input.type === 'track' ? input.targetValue : null,
    p_target_unit: input.type === 'track' ? input.targetUnit?.trim() || 'times' : null,
  });
  if (!result.error) refreshTasks();
  return { data: result.data as DayTask | null, error: result.error };
}

export interface ImportTaskItem { name: string; effort: number | null; due_date?: string | null; tags?: string[] | string; priority?: TaskPriority }
export interface ImportTasksResult { inserted: number; skipped: number; invalid: number; tasks: Task[] }

/**
 * Bulk-import backlog tasks (Task 24). Authenticated, capped at 500 items per call. Server-side
 * validation and case-insensitive de-duplication against both the payload and the existing backlog;
 * new rows are inserted in one batch with ranks continuing after the current max.
 */
export async function importTasks(items: ImportTaskItem[]): Promise<{ data: ImportTasksResult | null; error: Error | null }> {
  const { supabase, userId, error: authError } = await authenticatedClient();
  if (authError || !userId) return { data: null, error: new Error('Unauthorized') };
  if (!Array.isArray(items)) return { data: null, error: new Error('Invalid import payload.') };
  if (items.length > 500) return { data: null, error: new Error('Import is limited to 500 tasks at a time.') };

  const existing = await (supabase as any).from('tasks').select('name, rank').eq('user_id', userId);
  if (existing.error) return { data: null, error: existing.error };
  const seen = new Set<string>(((existing.data ?? []) as Array<{ name: string }>).map((task) => task.name.trim().toLowerCase()));
  let maxRank = ((existing.data ?? []) as Array<{ rank: number }>).reduce((max, task) => Math.max(max, task.rank), -1);

  let invalid = 0;
  let skipped = 0;
  const rows: Array<ReturnType<typeof validateTask> & { user_id: string; rank: number }> = [];
  for (const item of items) {
    let values;
    try { values = validateTask(item); } catch { invalid += 1; continue; }
    const key = values.name.toLowerCase();
    if (seen.has(key)) { skipped += 1; continue; }
    seen.add(key);
    maxRank += 1;
    rows.push({ user_id: userId, ...values, rank: maxRank });
  }

  let inserted: Task[] = [];
  if (rows.length) {
    const insert = await (supabase as any).from('tasks').insert(rows).select();
    if (insert.error) return { data: null, error: insert.error };
    inserted = (insert.data ?? []) as Task[];
    refreshTasks();
  }
  return { data: { inserted: inserted.length, skipped, invalid, tasks: inserted }, error: null };
}

'use server';

import { revalidatePath } from 'next/cache';
import { createClient } from '@/lib/supabase/server';
import { assertDateKey } from '@/lib/calendar-date';
import { cleanName, cleanNote, MAX_BATCH_TASKS, normalizeTags, TASK_PRIORITIES, type TaskPriority } from '@/lib/tasks/fields';
import { dayTaskNameFrom, profileTodayKey, validateDayTaskSchedule } from '@/lib/day-tasks/validation';
import { deleteDayTask, updateDayTask, type CreateDayTaskInput } from '@/actions/day-tasks';
import type { DayTask, Task } from '@/types/database';

export interface TaskInput { name: string; note?: string | null; due_date?: string | null; tags?: string[] | string; priority?: TaskPriority }

async function authenticatedClient() {
  const supabase = await createClient();
  const { data: claims, error } = await supabase.auth.getClaims();
  return { supabase, userId: claims?.claims.sub, error };
}

/** Validates the user-editable fields. Create applies defaults; update keeps only the fields the caller sent. Unknown keys (rank, completed_at, user_id, effort) are never copied. */
function validateTaskFields(input: Partial<TaskInput>, partial: boolean) {
  const values: { name?: string; note?: string | null; due_date?: string | null; tags?: string[]; priority?: TaskPriority } = {};
  if (!partial || input.name !== undefined) values.name = cleanName(input.name);
  if (!partial || input.note !== undefined) values.note = cleanNote(input.note);
  if (!partial || input.priority !== undefined) {
    const priority = input.priority ?? 'normal';
    if (!TASK_PRIORITIES.includes(priority)) throw new Error('Priority must be low, normal or high.');
    values.priority = priority;
  }
  if (!partial || input.due_date !== undefined) {
    const due_date = input.due_date || null;
    if (due_date !== null) {
      try { assertDateKey(due_date); } catch { throw new Error('Enter a valid due date.'); }
    }
    values.due_date = due_date;
  }
  if (!partial || input.tags !== undefined) values.tags = normalizeTags(input.tags ?? []);
  return values;
}

function refreshTasks() {
  revalidatePath('/');
  revalidatePath('/tasks');
  revalidatePath('/tasks/history');
}

async function lowestRank(supabase: unknown, userId: string) {
  const lowest = await (supabase as any).from('tasks').select('rank').eq('user_id', userId).order('rank', { ascending: true }).limit(1).maybeSingle();
  return { min: (lowest.data?.rank ?? null) as number | null, error: lowest.error };
}

export async function createTask(input: TaskInput & { effort?: never }) {
  let values;
  try { values = validateTaskFields(input, false); } catch (error) { return { data: null, error: error as Error }; }
  const { supabase, userId, error: authError } = await authenticatedClient();
  if (authError || !userId) return { data: null, error: new Error('Unauthorized') };
  const lowest = await lowestRank(supabase, userId);
  if (lowest.error) return { data: null, error: lowest.error };
  const result = await (supabase as any).from('tasks').insert({ user_id: userId, ...values, rank: lowest.min === null ? 0 : lowest.min - 1 }).select().single();
  if (!result.error) refreshTasks();
  return { data: result.data as Task | null, error: result.error };
}

/** Quick multi-add: one row per name, inserted above the existing tasks in the given order (first name on top). */
export async function createTasks(names: string[]) {
  let cleaned: string[];
  try {
    if (!Array.isArray(names) || names.length === 0) throw new Error('Enter at least one task.');
    if (names.length > MAX_BATCH_TASKS) throw new Error(`Add at most ${MAX_BATCH_TASKS} tasks at a time.`);
    cleaned = names.map(cleanName);
  } catch (error) { return { data: null, error: error as Error }; }
  const { supabase, userId, error: authError } = await authenticatedClient();
  if (authError || !userId) return { data: null, error: new Error('Unauthorized') };
  const lowest = await lowestRank(supabase, userId);
  if (lowest.error) return { data: null, error: lowest.error };
  const start = lowest.min === null ? 0 : lowest.min - cleaned.length;
  const rows = cleaned.map((name, index) => ({ user_id: userId, name, tags: [], priority: 'normal', rank: start + index }));
  const result = await (supabase as any).from('tasks').insert(rows).select();
  if (!result.error) refreshTasks();
  return { data: (result.data ?? null) as Task[] | null, error: result.error };
}

export async function updateTask(taskId: string, input: Partial<TaskInput>) {
  let values;
  try { values = validateTaskFields(input, true); } catch (error) { return { data: null, error: error as Error }; }
  if (Object.keys(values).length === 0) return { data: null, error: new Error('Nothing to update.') };
  const { supabase, userId, error: authError } = await authenticatedClient();
  if (authError || !userId) return { data: null, error: new Error('Unauthorized') };
  const result = await (supabase as any).from('tasks').update(values).eq('id', taskId).eq('user_id', userId).select().single();
  if (result.error) return { data: null, error: result.error };
  refreshTasks();
  // A rename also renames the linked day task, if any (no row matches when it is not scheduled). The list
  // rename stands either way; a failed day rename is returned as the error so the caller can retry it.
  if (values.name !== undefined) {
    const synced = await (supabase as any).from('day_tasks').update({ name: dayTaskNameFrom(values.name) }).eq('source_task_id', taskId).eq('user_id', userId);
    if (synced.error) return { data: result.data as Task, error: new Error('Renamed in your list, but not on its day. Try again.') };
  }
  return { data: result.data as Task, error: null };
}

export async function deleteTask(taskId: string) {
  const { supabase, userId, error: authError } = await authenticatedClient();
  if (authError || !userId) return { error: new Error('Unauthorized') };
  const result = await (supabase as any).from('tasks').delete().eq('id', taskId).eq('user_id', userId);
  if (!result.error) refreshTasks();
  return result;
}

/** `orderedIds` must be exactly the caller's open tasks; the RPC validates that and rewrites ranks atomically. */
export async function reorderTasks(orderedIds: string[]) {
  if (!Array.isArray(orderedIds)) return { data: null, error: new Error('Invalid task order.') };
  const { supabase, error: authError, userId } = await authenticatedClient();
  if (authError || !userId) return { data: null, error: new Error('Unauthorized') };
  const result = await (supabase as any).rpc('reorder_list_tasks', { p_ordered_ids: orderedIds });
  if (result.error) return { data: null, error: result.error };
  refreshTasks();
  return { data: orderedIds, error: null };
}

/**
 * Tick or un-tick a list task. "Today" is computed here in the profile time zone; the RPC does the
 * whole change in one transaction (unlinked: tasks.completed_at; linked yes/no: the day task's state,
 * moving a future day task to today first). Linked track/time tasks are rejected by the RPC.
 */
export async function setTaskCompleted(taskId: string, completed: boolean) {
  if (typeof completed !== 'boolean') return { data: null, error: new Error('Invalid request.') };
  const { supabase, userId, error: authError } = await authenticatedClient();
  if (authError || !userId) return { data: null, error: new Error('Unauthorized') };
  const todayKey = await profileTodayKey(supabase, userId);
  const result = await (supabase as any).rpc('set_list_task_completed', { p_task_id: taskId, p_today: todayKey, p_completed: completed });
  if (result.error) return { data: null, error: result.error };
  refreshTasks();
  return { data: { id: taskId, completed }, error: null };
}

/** Schedule a list task onto a day: creates the linked day task. The list task stays. */
export async function scheduleTask(taskId: string, input: Omit<CreateDayTaskInput, 'name'>) {
  let validated;
  try { validated = validateDayTaskSchedule(input); } catch (error) { return { data: null, error: error as Error }; }
  const { supabase, userId, error: authError } = await authenticatedClient();
  if (authError || !userId) return { data: null, error: new Error('Unauthorized') };
  const track = input.type === 'track';
  const result = await (supabase as any).rpc('schedule_list_task', {
    p_task_id: taskId,
    p_task_date: input.taskDate,
    p_type: input.type,
    p_target_value: track ? validated.targetValue : null,
    p_target_unit: track ? validated.targetUnit : null,
  });
  if (result.error) return { data: null, error: result.error };
  refreshTasks();
  let dayTask = result.data as DayTask;
  // The RPC copies the full list name; a day task name must fit TASK_NAME_MAX. The day task is already
  // scheduled, so a failed shortening is not reported as a failed schedule: rename and "Change day"
  // shorten it again.
  const name = dayTaskNameFrom(dayTask.name);
  if (name !== dayTask.name) {
    const renamed = await (supabase as any).from('day_tasks').update({ name }).eq('id', dayTask.id).eq('user_id', userId).select().single();
    if (!renamed.error && renamed.data) dayTask = renamed.data as DayTask;
  }
  return { data: dayTask, error: null };
}

async function linkedDayTask(supabase: unknown, userId: string, taskId: string) {
  const result = await (supabase as any).from('day_tasks').select('*').eq('source_task_id', taskId).eq('user_id', userId).maybeSingle();
  if (result.error) return { data: null, error: result.error };
  if (!result.data) return { data: null, error: new Error('This task is not scheduled.') };
  return { data: result.data as DayTask, error: null };
}

/** Move a scheduled list task to another day, through the same validation and update as editing the day task. */
export async function rescheduleTask(taskId: string, dateKey: string) {
  try { assertDateKey(dateKey); } catch { return { data: null, error: new Error('Choose a valid date.') }; }
  const { supabase, userId, error: authError } = await authenticatedClient();
  if (authError || !userId) return { data: null, error: new Error('Unauthorized') };
  const linked = await linkedDayTask(supabase, userId, taskId);
  if (!linked.data) return { data: null, error: linked.error };
  const dayTask = linked.data;
  const completed = await (supabase as any).rpc('day_task_completed_at', { p_day_task_id: dayTask.id });
  if (completed.error) return { data: null, error: completed.error };
  if (completed.data) return { data: null, error: new Error('This task is done. Un-tick it before moving it.') };
  const result = await updateDayTask(dayTask.id, {
    name: dayTaskNameFrom(dayTask.name),
    taskDate: dateKey,
    targetValue: dayTask.target_value ?? undefined,
    targetUnit: dayTask.target_unit ?? undefined,
  });
  if (result.error) return { data: null, error: result.error };
  refreshTasks();
  return { data: result.data, error: null };
}

/** Remove a list task from its day: deletes the linked day task only (a completed one keeps the task done). */
export async function unscheduleTask(taskId: string) {
  const { supabase, userId, error: authError } = await authenticatedClient();
  if (authError || !userId) return { data: null, error: new Error('Unauthorized') };
  const linked = await linkedDayTask(supabase, userId, taskId);
  if (!linked.data) return { data: null, error: linked.error };
  const result = await deleteDayTask(linked.data.id);
  if (result.error) return { data: null, error: result.error };
  refreshTasks();
  return { data: { id: taskId }, error: null };
}

export interface ImportTaskItem { name: string; effort?: number | null; due_date?: string | null; tags?: string[] | string; priority?: TaskPriority }
export interface ImportTasksResult { inserted: number; skipped: number; invalid: number; tasks: Task[] }

function validateImportItem(item: ImportTaskItem) {
  const values = validateTaskFields(item, false) as { name: string };
  const effort = item.effort == null ? null : Number(item.effort);
  if (effort !== null && (!Number.isInteger(effort) || effort < 1 || effort > 5)) throw new Error('Effort must be a whole number from 1 to 5.');
  return { ...values, effort };
}


/**
 * Bulk-import backlog tasks (Task 24). Authenticated, capped at 500 items per call. Server-side
 * validation and case-insensitive de-duplication against both the payload and the existing backlog;
 * new rows are inserted in one batch above the existing tasks (min rank - count), in file order.
 */
export async function importTasks(items: ImportTaskItem[]): Promise<{ data: ImportTasksResult | null; error: Error | null }> {
  const { supabase, userId, error: authError } = await authenticatedClient();
  if (authError || !userId) return { data: null, error: new Error('Unauthorized') };
  if (!Array.isArray(items)) return { data: null, error: new Error('Invalid import payload.') };
  if (items.length > 500) return { data: null, error: new Error('Import is limited to 500 tasks at a time.') };

  const existing = await (supabase as any).from('tasks').select('name, rank').eq('user_id', userId);
  if (existing.error) return { data: null, error: existing.error };
  const seen = new Set<string>(((existing.data ?? []) as Array<{ name: string }>).map((task) => task.name.trim().toLowerCase()));
  const minRank = ((existing.data ?? []) as Array<{ rank: number }>).reduce<number | null>((min, task) => (min === null ? task.rank : Math.min(min, task.rank)), null);

  let invalid = 0;
  let skipped = 0;
  const rows: Array<Record<string, unknown>> = [];
  for (const item of items) {
    let values;
    try { values = validateImportItem(item); } catch { invalid += 1; continue; }
    const key = values.name.toLowerCase();
    if (seen.has(key)) { skipped += 1; continue; }
    seen.add(key);
    rows.push({ user_id: userId, ...values });
  }
  const start = minRank === null ? 0 : minRank - rows.length;
  rows.forEach((row, index) => { row.rank = start + index; });

  let inserted: Task[] = [];
  if (rows.length) {
    const insert = await (supabase as any).from('tasks').insert(rows).select();
    if (insert.error) return { data: null, error: insert.error };
    inserted = (insert.data ?? []) as Task[];
    refreshTasks();
  }
  return { data: { inserted: inserted.length, skipped, invalid, tasks: inserted }, error: null };
}

'use server';

import { actionError } from '@/lib/action-error';
import { revalidateViews } from '@/lib/revalidate-views';
import { getClaimsClient } from '@/lib/auth/server-client';
import { cleanName } from '@/lib/tasks/fields';
import type { TaskItem } from '@/types/database';

function refreshTasks() {
  revalidateViews('tasks');
}

export async function addTaskItem(taskId: string, name: string) {
  let clean: string;
  try { clean = cleanName(name); } catch (error) { return { data: null, error: actionError(error) }; }
  const { supabase, userId } = await getClaimsClient();
  if (!userId) return { data: null, error: new Error('Unauthorized') };
  const last = await (supabase as any).from('task_items').select('position').eq('task_id', taskId).eq('user_id', userId).order('position', { ascending: false }).limit(1).maybeSingle();
  if (last.error) return { data: null, error: last.error };
  // The database trigger rejects the 51st item ("A task can have at most 50 items").
  const result = await (supabase as any).from('task_items').insert({ user_id: userId, task_id: taskId, name: clean, position: (last.data?.position ?? -1) + 1 }).select().single();
  if (!result.error) refreshTasks();
  return { data: result.data as TaskItem | null, error: result.error };
}

export async function updateTaskItem(itemId: string, input: { name?: string; is_done?: boolean }) {
  const values: { name?: string; is_done?: boolean } = {};
  try {
    if (input.name !== undefined) values.name = cleanName(input.name);
    if (input.is_done !== undefined) values.is_done = Boolean(input.is_done);
    if (Object.keys(values).length === 0) throw new Error('Nothing to update.');
  } catch (error) { return { data: null, error: actionError(error) }; }
  const { supabase, userId } = await getClaimsClient();
  if (!userId) return { data: null, error: new Error('Unauthorized') };
  const result = await (supabase as any).from('task_items').update(values).eq('id', itemId).eq('user_id', userId).select().single();
  if (!result.error) refreshTasks();
  return { data: result.data as TaskItem | null, error: result.error };
}

export async function deleteTaskItem(itemId: string) {
  const { supabase, userId } = await getClaimsClient();
  if (!userId) return { error: new Error('Unauthorized') };
  const result = await (supabase as any).from('task_items').delete().eq('id', itemId).eq('user_id', userId);
  if (!result.error) refreshTasks();
  return result;
}

/** Rewrites positions 0..n-1; `orderedIds` must be exactly the task's current items. */
export async function reorderTaskItems(taskId: string, orderedIds: string[]) {
  if (!Array.isArray(orderedIds) || orderedIds.length > 50 || new Set(orderedIds).size !== orderedIds.length) return { data: null, error: actionError('Invalid item order.') };
  const { supabase, userId } = await getClaimsClient();
  if (!userId) return { data: null, error: new Error('Unauthorized') };
  const owned = await (supabase as any).from('task_items').select('id, position').eq('task_id', taskId).eq('user_id', userId);
  if (owned.error) return { data: null, error: owned.error };
  const before = (owned.data ?? []) as Array<{ id: string; position: number }>;
  const ids = before.map((row) => row.id);
  if (ids.length !== orderedIds.length || ids.some((id) => !orderedIds.includes(id))) return { data: null, error: actionError('Item order is out of date. Refresh and try again.') };
  const setPosition = (id: string, position: number) => (supabase as any).from('task_items').update({ position }).eq('id', id).eq('task_id', taskId).eq('user_id', userId);
  // One update per row: an upsert would need every name, and its insert trigger rejects a task with 50 items.
  const updates = await Promise.all(orderedIds.map((id, position) => setPosition(id, position)));
  const failed = updates.find((result: { error?: unknown }) => result.error)?.error;
  if (failed) {
    // Put the old order back, only on rows still where this call left them.
    // shortcut: if these writes fail too, a mixed order stays; a transactional RPC would rule that out.
    await Promise.all(before.map((row) => setPosition(row.id, row.position).eq('position', orderedIds.indexOf(row.id))));
    return { data: null, error: failed };
  }
  refreshTasks();
  return { data: orderedIds, error: null };
}

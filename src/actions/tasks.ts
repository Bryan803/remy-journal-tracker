'use server';

import { revalidatePath } from 'next/cache';
import { createClient } from '@/lib/supabase/server';
import { createDayTask, type CreateDayTaskInput } from '@/actions/day-tasks';
import { suggestTaskOrder } from '@/lib/tasks';
import type { Task } from '@/types/database';

export interface TaskInput { name: string; effort?: number | null }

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
  return { name, effort };
}

function refreshTasks() {
  revalidatePath('/');
  revalidatePath('/tasks');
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
  try { values = validateTask(input); } catch (error) { return { data: null, error: error as Error }; }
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
  const taskResult = await (supabase as any).from('tasks').select('*').eq('id', taskId).eq('user_id', userId).single();
  if (taskResult.error || !taskResult.data) return { data: null, error: taskResult.error ?? new Error('Task not found') };
  const created = await createDayTask({ ...input, name: taskResult.data.name });
  if (created.error || !created.data) return created;
  const removed = await (supabase as any).from('tasks').delete().eq('id', taskId).eq('user_id', userId);
  if (removed.error) return { data: created.data, error: new Error('The day task was created, but the backlog item could not be removed.') };
  refreshTasks();
  return created;
}

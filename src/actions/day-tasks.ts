'use server';

import { createClient } from '@/lib/supabase/server';
import { assertDateKey, assertResultDateEditable, dateKeyFromDate } from '@/lib/calendar-date';
import { applyDayTaskStateAsOf } from '@/lib/day-tasks/state';
import type { DayTask, DayTaskState, DayTaskType, Profile } from '@/types/database';
import { normalizeEntryNote } from '@/lib/entry-notes';
import { TASK_NAME_MAX, TRACKER_LABEL_MAX } from '@/lib/text-limits';

export interface CreateDayTaskInput {
  name: string;
  taskDate: string;
  type: DayTaskType;
  targetValue?: number;
  targetUnit?: string;
}

export interface UpdateDayTaskInput {
  name: string;
  taskDate: string;
  targetValue?: number;
  targetUnit?: string;
}

async function authenticatedClient() {
  const supabase = await createClient();
  const { data: claims, error } = await supabase.auth.getClaims();
  return { supabase, userId: claims?.claims.sub, error };
}

function validateTaskDefinition(input: CreateDayTaskInput | (UpdateDayTaskInput & { type: DayTaskType })) {
  const name = input.name.trim();
  assertDateKey(input.taskDate);
  // Accept decimals; round to 2 dp at the trust boundary. Reject non-numeric targets for track tasks.
  const rawTarget = input.targetValue;
  const targetValue = rawTarget === undefined || rawTarget === null ? 0 : Math.round(Number(rawTarget) * 100) / 100;
  if (!name || (input.type === 'track' && (!Number.isFinite(targetValue) || targetValue <= 0))) {
    throw new Error('Enter a name, date, and positive target for tracking tasks.');
  }
  if (name.length > TASK_NAME_MAX) {
    throw new Error(`Task name must be ${TASK_NAME_MAX} characters or fewer`);
  }
  const targetUnit = input.targetUnit?.trim() || 'times';
  if (targetUnit.length > TRACKER_LABEL_MAX) {
    throw new Error(`Unit must be ${TRACKER_LABEL_MAX} characters or fewer`);
  }
  return { name, targetValue, targetUnit };
}

async function requireEditableTaskDate(
  supabase: Awaited<ReturnType<typeof createClient>>,
  userId: string,
  dateKey: string,
) {
  assertDateKey(dateKey);
  const { data: profile } = await supabase.from('profiles').select('timezone').eq('id', userId).maybeSingle();
  const todayKey = dateKeyFromDate(new Date(), (profile as Pick<Profile, 'timezone'> | null)?.timezone ?? 'UTC');
  assertResultDateEditable(dateKey, todayKey);
}

async function getOwnedTask(supabase: Awaited<ReturnType<typeof createClient>>, userId: string, taskId: string) {
  return (supabase as any).from('day_tasks').select('*').eq('id', taskId).eq('user_id', userId).single();
}

async function effectiveState(supabase: Awaited<ReturnType<typeof createClient>>, userId: string, taskId: string, dateKey: string) {
  const { data } = await (supabase as any)
    .from('day_task_states')
    .select('*')
    .eq('task_id', taskId)
    .eq('user_id', userId)
    .lte('state_date', dateKey)
    .order('state_date', { ascending: false })
    .limit(1)
    .maybeSingle();
  return data as DayTaskState | null;
}

async function saveState(
  supabase: Awaited<ReturnType<typeof createClient>>,
  task: DayTask,
  dateKey: string,
  values: Pick<DayTaskState, 'current_value' | 'completed_time' | 'submitted_at' | 'completed_at'> & Partial<Pick<DayTaskState, 'note'>>,
) {
  const result = await (supabase as any).from('day_task_states').upsert({
    task_id: task.id,
    user_id: task.user_id,
    state_date: dateKey,
    ...values,
  }, { onConflict: 'task_id,state_date' }).select().single();
  return {
    data: result.data ? applyDayTaskStateAsOf(task, [result.data as DayTaskState], dateKey) : null,
    error: result.error,
  };
}

export async function createDayTask(input: CreateDayTaskInput) {
  const { supabase, userId, error: authError } = await authenticatedClient();
  if (authError || !userId) return { data: null, error: new Error('Unauthorized') };
  let validated;
  try { validated = validateTaskDefinition(input); } catch (error) { return { data: null, error: error as Error }; }

  const result = await (supabase as any).from('day_tasks').insert({
    user_id: userId,
    name: validated.name,
    task_date: input.taskDate,
    type: input.type,
    target_value: input.type === 'track' ? validated.targetValue : null,
    target_unit: input.type === 'track' ? validated.targetUnit : null,
    current_value: input.type === 'track' ? 0 : null,
    completed_time: null,
    submitted_at: null,
    completed_at: null,
  }).select().single();
  if (result.error || !result.data) return result;
  const task = result.data as DayTask;
  const state = await saveState(supabase, task, input.taskDate, {
    current_value: input.type === 'track' ? 0 : null,
    completed_time: null,
    submitted_at: null,
    completed_at: null,
  });
  return state.error ? { data: null, error: state.error } : state;
}

export async function updateDayTask(taskId: string, input: UpdateDayTaskInput) {
  const { supabase, userId, error: authError } = await authenticatedClient();
  if (authError || !userId) return { data: null, error: new Error('Unauthorized') };
  const current = await getOwnedTask(supabase, userId, taskId);
  if (current.error || !current.data) return { data: null, error: current.error ?? new Error('Task not found') };
  const task = current.data as DayTask;
  let validated;
  try { validated = validateTaskDefinition({ ...input, type: task.type }); } catch (error) { return { data: null, error: error as Error }; }
  const result = await (supabase as any).from('day_tasks').update({
    name: validated.name,
    task_date: input.taskDate,
    target_value: task.type === 'track' ? validated.targetValue : null,
    target_unit: task.type === 'track' ? validated.targetUnit : null,
  }).eq('id', taskId).eq('user_id', userId).select().single();
  return { data: result.data as DayTask | null, error: result.error };
}

export async function updateDayTaskProgress(taskId: string, dateKey: string, value: number) {
  const { supabase, userId, error: authError } = await authenticatedClient();
  if (authError || !userId) return { data: null, error: new Error('Unauthorized') };
  const [editable, result] = await Promise.all([
    requireEditableTaskDate(supabase, userId, dateKey).then(() => null).catch((error: Error) => error),
    getOwnedTask(supabase, userId, taskId),
  ]);
  if (editable) return { data: null, error: editable };
  const task = result.data as DayTask | null;
  if (result.error || !task || task.type !== 'track') return { data: null, error: result.error ?? new Error('Tracking task not found') };
  const currentValue = Math.max(0, Math.round(value * 100) / 100);
  const submittedAt = new Date().toISOString();
  return saveState(supabase, task, dateKey, {
    current_value: currentValue,
    completed_time: null,
    submitted_at: submittedAt,
    completed_at: currentValue >= (task.target_value ?? 1) ? submittedAt : null,
  });
}

export async function completeDayTaskAtTime(taskId: string, dateKey: string, completedTime: string) {
  const { supabase, userId, error: authError } = await authenticatedClient();
  if (authError || !userId) return { data: null, error: new Error('Unauthorized') };
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(completedTime)) return { data: null, error: new Error('Enter a valid time.') };
  const [editable, result] = await Promise.all([
    requireEditableTaskDate(supabase, userId, dateKey).then(() => null).catch((error: Error) => error),
    getOwnedTask(supabase, userId, taskId),
  ]);
  if (editable) return { data: null, error: editable };
  const task = result.data as DayTask | null;
  if (result.error || !task || task.type !== 'time') return { data: null, error: result.error ?? new Error('Time task not found') };
  const submittedAt = new Date().toISOString();
  return saveState(supabase, task, dateKey, { current_value: null, completed_time: completedTime, submitted_at: submittedAt, completed_at: submittedAt });
}

export async function setDayTaskCompleted(taskId: string, dateKey: string, completed: boolean) {
  const { supabase, userId, error: authError } = await authenticatedClient();
  if (authError || !userId) return { data: null, error: new Error('Unauthorized') };
  // The editable-date check (needs the profile tz), the owned-task read and the prior state are
  // independent — run them in one round-trip instead of four serial hops (cuts tap latency,
  // especially cross-region on hosted Supabase).
  const [editable, result, previous] = await Promise.all([
    requireEditableTaskDate(supabase, userId, dateKey).then(() => null).catch((error: Error) => error),
    getOwnedTask(supabase, userId, taskId),
    effectiveState(supabase, userId, taskId, dateKey),
  ]);
  if (editable) return { data: null, error: editable };
  const task = result.data as DayTask | null;
  if (result.error || !task || task.type !== 'yes_no') return { data: null, error: result.error ?? new Error('Yes/no task not found') };
  const submittedAt = new Date().toISOString();
  return saveState(supabase, task, dateKey, {
    current_value: previous?.current_value ?? null,
    completed_time: previous?.completed_time ?? null,
    submitted_at: submittedAt,
    completed_at: completed ? submittedAt : null,
  });
}

export async function updateDayTaskNote(taskId: string, dateKey: string, value: string) {
  const { supabase, userId, error: authError } = await authenticatedClient();
  if (authError || !userId) return { data: null, error: new Error('Unauthorized') };
  try { await requireEditableTaskDate(supabase, userId, dateKey); } catch (error) { return { data: null, error: error as Error }; }
  const result = await getOwnedTask(supabase, userId, taskId);
  const task = result.data as DayTask | null;
  if (result.error || !task) return { data: null, error: result.error ?? new Error('Task not found') };
  const previous = await effectiveState(supabase, userId, taskId, dateKey);
  try {
    return saveState(supabase, task, dateKey, {
      current_value: previous?.current_value ?? (task.type === 'track' ? 0 : null),
      completed_time: previous?.completed_time ?? null,
      submitted_at: previous?.submitted_at ?? null,
      completed_at: previous?.completed_at ?? null,
      note: normalizeEntryNote(value),
    });
  } catch (error) {
    return { data: null, error: error as Error };
  }
}

export async function deleteDayTask(taskId: string) {
  const { supabase, userId, error: authError } = await authenticatedClient();
  if (authError || !userId) return { error: new Error('Unauthorized') };
  return (supabase as any).from('day_tasks').delete().eq('id', taskId).eq('user_id', userId);
}

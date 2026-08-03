'use server';

import { createClient } from '@/lib/supabase/server';
import type { DayTaskType } from '@/types/database';

interface CreateDayTaskInput {
  name: string;
  taskDate: string;
  type: DayTaskType;
  targetValue?: number;
  targetUnit?: string;
}

async function authenticatedClient() {
  const supabase = await createClient();
  const { data: claims, error } = await supabase.auth.getClaims();
  return { supabase, userId: claims?.claims.sub, error };
}

export async function createDayTask(input: CreateDayTaskInput) {
  const { supabase, userId, error: authError } = await authenticatedClient();
  const name = input.name.trim();
  const targetValue = Math.round(input.targetValue ?? 0);

  if (authError || !userId) return { data: null, error: new Error('Unauthorized') };
  if (!name || !/^\d{4}-\d{2}-\d{2}$/.test(input.taskDate) || (input.type === 'track' && targetValue <= 0)) {
    return { data: null, error: new Error('Enter a name, date, and positive target for tracking tasks.') };
  }

  return (supabase as any)
    .from('day_tasks')
    .insert({
      user_id: userId,
      name,
      task_date: input.taskDate,
      type: input.type,
      target_value: input.type === 'track' ? targetValue : null,
      target_unit: input.type === 'track' ? input.targetUnit?.trim() || 'times' : null,
      current_value: input.type === 'track' ? 0 : null,
      completed_time: null,
      submitted_at: null,
      completed_at: null,
    })
    .select()
    .single();
}

export async function updateDayTaskProgress(taskId: string, value: number) {
  const { supabase, userId, error: authError } = await authenticatedClient();
  if (authError || !userId) return { data: null, error: new Error('Unauthorized') };

  const { data: task, error: taskError } = await (supabase as any)
    .from('day_tasks')
    .select('target_value, type')
    .eq('id', taskId)
    .eq('user_id', userId)
    .single();
  if (taskError || !task || task.type !== 'track') return { data: null, error: taskError ?? new Error('Tracking task not found') };

  const currentValue = Math.max(0, Math.round(value));
  const submittedAt = new Date().toISOString();
  return (supabase as any)
    .from('day_tasks')
    .update({
      current_value: currentValue,
      submitted_at: submittedAt,
      completed_at: currentValue >= task.target_value ? submittedAt : null,
    })
    .eq('id', taskId)
    .eq('user_id', userId)
    .select()
    .single();
}

export async function completeDayTaskAtTime(taskId: string, completedTime: string) {
  const { supabase, userId, error: authError } = await authenticatedClient();
  if (authError || !userId) return { data: null, error: new Error('Unauthorized') };
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(completedTime)) return { data: null, error: new Error('Enter a valid time.') };

  const submittedAt = new Date().toISOString();
  return (supabase as any)
    .from('day_tasks')
    .update({ completed_time: completedTime, submitted_at: submittedAt, completed_at: submittedAt })
    .eq('id', taskId)
    .eq('user_id', userId)
    .eq('type', 'time')
    .select()
    .single();
}

export async function setDayTaskCompleted(taskId: string, completed: boolean) {
  const { supabase, userId, error: authError } = await authenticatedClient();
  if (authError || !userId) return { data: null, error: new Error('Unauthorized') };

  const submittedAt = new Date().toISOString();
  return (supabase as any)
    .from('day_tasks')
    .update({ submitted_at: submittedAt, completed_at: completed ? submittedAt : null })
    .eq('id', taskId)
    .eq('user_id', userId)
    .eq('type', 'yes_no')
    .select()
    .single();
}

export async function deleteDayTask(taskId: string) {
  const { supabase, userId, error: authError } = await authenticatedClient();
  if (authError || !userId) return { error: new Error('Unauthorized') };
  return (supabase as any).from('day_tasks').delete().eq('id', taskId).eq('user_id', userId);
}

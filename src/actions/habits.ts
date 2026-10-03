'use server';

import { createClient } from '@/lib/supabase/server';
import type { Database } from '@/types/database';
import type { HabitType, ScheduleType, ScheduleConfig, TrackerMode } from '@/types/database';

type HabitInsert = Database['public']['Tables']['habits']['Insert'];
type HabitUpdate = Database['public']['Tables']['habits']['Update'];

interface CreateHabitParams {
  name: string;
  description?: string | null;
  type: HabitType;
  target_value?: number | null;
  target_unit?: string | null;
  increment_step?: number | null;
  allow_over_target?: boolean;
  target_time?: string | null;
  tracker_positive_label?: string | null;
  tracker_negative_label?: string | null;
  tracker_mode?: TrackerMode;
  schedule_type: ScheduleType;
  schedule_config: ScheduleConfig;
  category_id?: string;
  is_private?: boolean;
}

export async function createHabit(params: CreateHabitParams) {
  const supabase = await createClient();

  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return { data: null, error: new Error('Unauthorized') };
  }

  if (params.type === 'time' && !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(params.target_time ?? '')) {
    return { data: null, error: new Error('Target time is required for clock-time habits.') };
  }
  if (params.increment_step != null && (!Number.isInteger(params.increment_step) || params.increment_step < 1 || params.increment_step > 10000)) {
    return { data: null, error: new Error('Increment step must be an integer from 1 to 10000.') };
  }
  const positiveLabel = params.tracker_positive_label?.trim() || 'Yes';
  const negativeLabel = params.tracker_negative_label?.trim() || 'No';

  const habitData: HabitInsert = {
    user_id: user.id,
    name: params.name,
    description: params.description ?? null,
    type: params.type,
    target_value: params.target_value ?? null,
    target_unit: params.target_unit ?? null,
    increment_step: params.type === 'count' ? params.increment_step ?? 1 : null,
    allow_over_target: params.type === 'count' || params.schedule_type === 'times_per_week' ? params.allow_over_target ?? false : false,
    target_time: params.type === 'time' ? params.target_time : null,
    tracker_positive_label: params.type === 'tracker' ? positiveLabel : 'Yes',
    tracker_negative_label: params.type === 'tracker' ? negativeLabel : 'No',
    tracker_mode: params.type === 'tracker' ? params.tracker_mode ?? 'choice' : 'choice',
    schedule_type: params.schedule_type,
    schedule_config: params.schedule_config,
    category_id: params.category_id ?? null,
    is_active: true,
    is_private: false,
    ...(params.is_private !== undefined ? { is_private: params.is_private } : {}),
  };

  const { data, error } = await (supabase as any)
    .from('habits')
    .insert(habitData)
    .select()
    .single();

  return { data, error };
}

export async function updateHabit(
  id: string,
  params: Partial<CreateHabitParams>
) {
  const supabase = await createClient();

  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return { data: null, error: new Error('Unauthorized') };
  }

  if (params.type === 'time' && !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(params.target_time ?? '')) {
    return { data: null, error: new Error('Target time is required for clock-time habits.') };
  }
  if (params.increment_step != null && (!Number.isInteger(params.increment_step) || params.increment_step < 1 || params.increment_step > 10000)) {
    return { data: null, error: new Error('Increment step must be an integer from 1 to 10000.') };
  }
  const positiveLabel = params.tracker_positive_label?.trim() || 'Yes';
  const negativeLabel = params.tracker_negative_label?.trim() || 'No';

  const habitUpdate: HabitUpdate = {
    name: params.name,
    description: params.description,
    type: params.type,
    target_value: params.target_value,
    target_unit: params.target_unit,
    increment_step: params.type === undefined ? params.increment_step : params.type === 'count' ? params.increment_step ?? 1 : null,
    allow_over_target: params.allow_over_target,
    target_time: params.type === 'time' ? params.target_time : null,
    tracker_positive_label: params.type === 'tracker' ? positiveLabel : undefined,
    tracker_negative_label: params.type === 'tracker' ? negativeLabel : undefined,
    tracker_mode: params.type === 'tracker' ? params.tracker_mode ?? 'choice' : undefined,
    schedule_type: params.schedule_type,
    schedule_config: params.schedule_config,
    category_id: params.category_id ?? undefined,
    is_private: params.is_private,
  };

  const result = await (supabase as any)
    .from('habits')
    .update(habitUpdate)
    .eq('id', id)
    .select()
    .single();

  return { data: result.data, error: result.error };
}

export async function deleteHabit(id: string) {
  const supabase = await createClient();

  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return { error: new Error('Unauthorized') };
  }

  const { error } = await supabase
    .from('habits')
    .delete()
    .eq('id', id)
    .eq('user_id', user.id);

  return { error };
}

export async function deleteHabits(ids: string[]) {
  const uniqueIds = [...new Set(ids)].filter(Boolean);
  if (uniqueIds.length === 0) return { deletedCount: 0, error: null };

  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return { deletedCount: 0, error: new Error('Unauthorized') };

  const { data, error } = await (supabase as any)
    .from('habits')
    .delete()
    .eq('user_id', user.id)
    .in('id', uniqueIds)
    .select('id');

  return { deletedCount: data?.length ?? 0, error };
}

export async function getHabits() {
  const supabase = await createClient();

  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return { data: null, error: new Error('Unauthorized') };
  }

  const { data, error } = await supabase
    .from('habits')
    .select(
      `
      *,
      categories (*)
    `
    )
    .eq('user_id', user.id)
    .eq('is_active', true)
    .order('name');

  return { data, error };
}

export async function getHabitById(id: string) {
  const supabase = await createClient();

  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return { data: null, error: new Error('Unauthorized') };
  }

  const { data, error } = await supabase
    .from('habits')
    .select(
      `
      *,
      categories (*),
      habit_completions (*)
    `
    )
    .eq('id', id)
    .eq('user_id', user.id)
    .order('completed_date', {
      foreignTable: 'habit_completions',
      ascending: false,
    })
    .limit(30, { foreignTable: 'habit_completions' })
    .single();

  return { data, error };
}

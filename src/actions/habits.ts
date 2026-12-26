'use server';

import { actionError } from '@/lib/action-error';
import { getUserClient } from '@/lib/auth/server-client';
import { isPrivacyUnlocked } from '@/lib/privacy';
import { revalidateApp } from '@/lib/revalidate-views';
import type { Database } from '@/types/database';
import type { HabitType, ScheduleType, ScheduleConfig, TrackerMode } from '@/types/database';
import { HABIT_NAME_MAX, HABIT_DESCRIPTION_MAX, TRACKER_LABEL_MAX } from '@/lib/text-limits';
import { scheduleSupportsCarryOver } from '@/lib/habits/carry-over';
import { scheduleConfigProblem } from '@/lib/habits/schedule-rules';

type HabitInsert = Database['public']['Tables']['habits']['Insert'];
type HabitUpdate = Database['public']['Tables']['habits']['Update'];

/**
 * Trust-boundary length checks for free-text habit fields. Returns an Error when a provided field
 * exceeds its limit; name/description are also trimmed by the caller. `undefined` fields are skipped
 * (partial update). Mirrors the client `maxLength` from `@/lib/text-limits`.
 */
function validateHabitText(p: Partial<CreateHabitParams>): Error | null {
  const over = (label: string, value: string | null | undefined, max: number) =>
    value != null && value.length > max ? actionError(`${label} must be ${max} characters or fewer`) : null;
  return (
    over('Name', p.name, HABIT_NAME_MAX) ??
    over('Description', p.description, HABIT_DESCRIPTION_MAX) ??
    over('Unit', p.target_unit, TRACKER_LABEL_MAX) ??
    over('Tracker label', p.tracker_positive_label, TRACKER_LABEL_MAX) ??
    over('Tracker label', p.tracker_negative_label, TRACKER_LABEL_MAX)
  );
}

/** Target, day and increment-step checks shared by create and update. A partial update is checked only on what it carries. */
function habitRuleError(p: Partial<CreateHabitParams>, creating = false): Error | null {
  if ((p.type === 'count' || p.type === 'timed') && (creating || p.target_value !== undefined) && !(Number.isFinite(p.target_value) && p.target_value! > 0)) return actionError('Enter a target greater than 0.');
  if (p.schedule_type === 'specific_days' && (creating || p.schedule_config !== undefined)
    && (scheduleConfigProblem(p.schedule_type, p.schedule_config) || !(p.schedule_config as { days: number[] }).days.length)) return actionError('Choose at least one day.');
  if (p.type === 'time' && !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(p.target_time ?? '')) return actionError('Target time is required for clock-time habits.');
  if (p.increment_step != null && (!Number.isInteger(p.increment_step) || p.increment_step < 1 || p.increment_step > 10000)) return actionError('Increment step must be an integer from 1 to 10000.');
  return null;
}

interface CreateHabitParams {
  name: string;
  description?: string | null;
  type: HabitType;
  target_value?: number | null;
  target_unit?: string | null;
  increment_step?: number | null;
  allow_over_target?: boolean;
  /** Saved only for specific_days and every_x_days; forced false for other schedules. */
  carry_over?: boolean;
  target_time?: string | null;
  tracker_positive_label?: string | null;
  tracker_negative_label?: string | null;
  tracker_mode?: TrackerMode;
  schedule_type: ScheduleType;
  schedule_config: ScheduleConfig;
  category_id?: string | null;
  is_private?: boolean;
}

export async function createHabit(params: CreateHabitParams) {
  const { supabase, user } = await getUserClient();
  if (!user) return { data: null, error: new Error('Unauthorized') };

  const ruleError = habitRuleError(params, true);
  if (ruleError) return { data: null, error: ruleError };
  const name = params.name.trim();
  if (!name) return { data: null, error: actionError('Name is required') };
  const description = params.description?.trim() || null;
  const lengthError = validateHabitText({ ...params, name, description });
  if (lengthError) return { data: null, error: lengthError };
  const positiveLabel = params.tracker_positive_label?.trim() || 'Yes';
  const negativeLabel = params.tracker_negative_label?.trim() || 'No';

  const habitData: HabitInsert = {
    user_id: user.id,
    name,
    description,
    type: params.type,
    target_value: params.target_value ?? null,
    target_unit: params.target_unit ?? null,
    increment_step: params.type === 'count' ? params.increment_step ?? 1 : null,
    allow_over_target: params.type === 'count' || params.schedule_type === 'times_per_week' ? params.allow_over_target ?? false : false,
    carry_over: scheduleSupportsCarryOver(params.schedule_type) ? params.carry_over === true : false,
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

  if (!error) revalidateApp();
  return { data, error };
}

export async function updateHabit(
  id: string,
  params: Partial<CreateHabitParams>
) {
  const { supabase, user } = await getUserClient();
  if (!user) return { data: null, error: new Error('Unauthorized') };

  const ruleError = habitRuleError(params);
  if (ruleError) return { data: null, error: ruleError };
  const name = params.name?.trim();
  if (name !== undefined && !name) return { data: null, error: actionError('Name is required') };
  const description = params.description === undefined ? undefined : (params.description?.trim() || null);
  const lengthError = validateHabitText({ ...params, name, description });
  if (lengthError) return { data: null, error: lengthError };
  const positiveLabel = params.tracker_positive_label?.trim() || 'Yes';
  const negativeLabel = params.tracker_negative_label?.trim() || 'No';

  // carry_over follows the schedule being saved; without one, enabling it checks the stored schedule.
  // If that read fails, carry_over is left out of the update rather than written as false.
  let scheduleType = params.schedule_type;
  if (scheduleType === undefined && params.carry_over === true) {
    const { data: stored } = await (supabase as any).from('habits').select('schedule_type').eq('id', id).eq('user_id', user.id).maybeSingle();
    scheduleType = (stored as { schedule_type?: ScheduleType } | null)?.schedule_type;
  }
  const carryOver = scheduleType === undefined
    ? (params.carry_over === true ? undefined : params.carry_over)
    : scheduleSupportsCarryOver(scheduleType) ? params.carry_over : false;

  const habitUpdate: HabitUpdate = {
    name,
    description,
    type: params.type,
    target_value: params.target_value,
    target_unit: params.target_unit,
    increment_step: params.type === undefined ? params.increment_step : params.type === 'count' ? params.increment_step ?? 1 : null,
    allow_over_target: params.allow_over_target,
    carry_over: carryOver,
    target_time: params.type === undefined ? undefined : params.type === 'time' ? params.target_time : null,
    tracker_positive_label: params.type === 'tracker' ? positiveLabel : undefined,
    tracker_negative_label: params.type === 'tracker' ? negativeLabel : undefined,
    tracker_mode: params.type === 'tracker' ? params.tracker_mode ?? 'choice' : undefined,
    schedule_type: params.schedule_type,
    schedule_config: params.schedule_config,
    category_id: params.category_id,
    is_private: params.is_private,
  };

  const result = await (supabase as any)
    .from('habits')
    .update(habitUpdate)
    .eq('id', id)
    .select()
    .single();

  if (!result.error) revalidateApp();
  return { data: result.data, error: result.error };
}

/**
 * Archives habits or restores them. An archived habit (is_active false) keeps its history, but leaves Home, the planner,
 * reminders and statistics.
 * shortcut: no archive dates are stored, so after a restore the archived days count as missed; store them if that bothers anyone.
 */
export async function setHabitsArchived(ids: string[], archived: boolean) {
  const uniqueIds = [...new Set(ids)].filter(Boolean);
  if (uniqueIds.length === 0) return { count: 0, error: null };

  const { supabase, user } = await getUserClient();
  if (!user) return { count: 0, error: new Error('Unauthorized') };

  let query = (supabase as any)
    .from('habits')
    .update({ is_active: !archived })
    .eq('user_id', user.id)
    .in('id', uniqueIds);
  // A page can stay open after Private locks again.
  if (!(await isPrivacyUnlocked())) query = query.eq('is_private', false);
  const { data, error } = await query.select('id');

  if (!error) revalidateApp();
  return { count: data?.length ?? 0, error };
}

export async function getHabits() {
  const { supabase, user } = await getUserClient();
  if (!user) return { data: null, error: new Error('Unauthorized') };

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
  const { supabase, user } = await getUserClient();
  if (!user) return { data: null, error: new Error('Unauthorized') };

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

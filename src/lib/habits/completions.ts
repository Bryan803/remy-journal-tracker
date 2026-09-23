'use server';

import { createClient } from '@/lib/supabase/server';
import type { HabitCompletion } from '@/types/database';
import { assertDateKey, assertResultDateEditable, dateKeyFromDate } from '@/lib/calendar-date';
import { isHabitAvailableOnDate } from '@/lib/habits/schedule-rules';
import { normalizeEntryNote } from '@/lib/entry-notes';

interface RecordCompletionParams {
  habitId: string;
  dateKey: string;
  completed: boolean;
  value?: number;
  inputText?: string;
  inputImageUrl?: string;
  completedTime?: string;
  trackerResponse?: boolean | null;
  trackerValue?: number;
}

export async function recordCompletion(params: RecordCompletionParams) {
  const supabase = await createClient();
  const { habitId, dateKey, completed, value, inputText, inputImageUrl, completedTime, trackerResponse, trackerValue } = params;
  assertDateKey(dateKey);
  const { data: claims, error: authError } = await supabase.auth.getClaims();
  const userId = claims?.claims.sub;
  if (authError || !userId) return { data: null, error: new Error('Unauthorized') };
  const [{ data: habit }, { data: profile }] = await Promise.all([
    (supabase as any).from('habits').select('*').eq('id', habitId).eq('user_id', userId).maybeSingle(),
    supabase.from('profiles').select('timezone').eq('id', userId).maybeSingle(),
  ]);
  const profileTimeZone = (profile as { timezone?: string } | null)?.timezone ?? 'UTC';
  try { assertResultDateEditable(dateKey, dateKeyFromDate(new Date(), profileTimeZone)); } catch (error) { return { data: null, error: error as Error }; }
  if (!habit || !isHabitAvailableOnDate(habit, dateKey, profileTimeZone)) return { data: null, error: new Error('Habit is not applicable on this date') };
  const numericTracker = habit.type === 'tracker' && habit.tracker_mode === 'number';
  if (habit.type === 'tracker' && !numericTracker && typeof trackerResponse !== 'boolean') return { data: null, error: new Error('Choice trackers require an explicit response') };
  if (numericTracker && (typeof trackerValue !== 'number' || !Number.isFinite(trackerValue))) return { data: null, error: new Error('Number trackers require a finite numeric value') };
  const submittedAt = new Date().toISOString();

  const { data, error } = await (supabase as any)
    .from('habit_completions')
    .upsert(
      {
        habit_id: habitId,
        completed_date: dateKey,
        completed: habit.type === 'tracker' ? true : completed,
        value: numericTracker ? trackerValue : value ?? null,
        input_text: inputText ?? null,
        input_image_url: inputImageUrl ?? null,
        completed_time: completedTime ?? null,
        tracker_response: habit.type === 'tracker' && !numericTracker ? trackerResponse : null,
        submitted_at: submittedAt,
        completed_at: completed ? submittedAt : null,
      },
      {
        onConflict: 'habit_id,completed_date',
      }
    )
    .select()
    .single();

  return { data, error };
}

export async function updateHabitCompletionNote(habitId: string, dateKey: string, value: string) {
  const supabase = await createClient();
  assertDateKey(dateKey);
  const { data: claims, error: authError } = await supabase.auth.getClaims();
  const userId = claims?.claims.sub;
  if (authError || !userId) return { data: null, error: new Error('Unauthorized') };
  const [{ data: habit }, { data: profile }] = await Promise.all([
    (supabase as any).from('habits').select('*').eq('id', habitId).eq('user_id', userId).maybeSingle(),
    supabase.from('profiles').select('timezone').eq('id', userId).maybeSingle(),
  ]);
  const timeZone = (profile as { timezone?: string } | null)?.timezone ?? 'UTC';
  try {
    assertResultDateEditable(dateKey, dateKeyFromDate(new Date(), timeZone));
    if (!habit || !isHabitAvailableOnDate(habit, dateKey, timeZone)) throw new Error('Habit is not applicable on this date');
    const note = normalizeEntryNote(value);
    const { data, error } = await (supabase as any).from('habit_completions').upsert(
      { habit_id: habitId, completed_date: dateKey, note },
      { onConflict: 'habit_id,completed_date' },
    ).select().single();
    return { data: data as HabitCompletion | null, error };
  } catch (error) {
    return { data: null, error: error as Error };
  }
}

export async function removeCompletion(habitId: string, date: Date) {
  const supabase = await createClient();
  const completedDate = date.toISOString().split('T')[0];

  const { error } = await supabase
    .from('habit_completions')
    .delete()
    .eq('habit_id', habitId)
    .eq('completed_date', completedDate);

  return { error };
}

export async function getCompletionsForDateRange(
  userId: string,
  startDate: Date,
  endDate: Date
) {
  const supabase = await createClient();
  const startDateStr = startDate.toISOString().split('T')[0];
  const endDateStr = endDate.toISOString().split('T')[0];

  const { data, error } = await supabase
    .from('habit_completions')
    .select(
      `
      *,
      habits!inner (
        user_id
      )
    `
    )
    .eq('habits.user_id', userId)
    .gte('completed_date', startDateStr)
    .lte('completed_date', endDateStr);

  return { data: data as HabitCompletion[], error };
}

export async function getCompletionsForDateKeyRange(
  userId: string,
  startDateKey: string,
  endDateKey: string
) {
  assertDateKey(startDateKey);
  assertDateKey(endDateKey);
  const supabase = await createClient();
  const { data, error } = await supabase
    .from('habit_completions')
    .select(`
      *,
      habits!inner (
        user_id
      )
    `)
    .eq('habits.user_id', userId)
    .gte('completed_date', startDateKey)
    .lte('completed_date', endDateKey);

  return { data: data as HabitCompletion[], error };
}

export async function isHabitCompletedOnDate(
  habitId: string,
  date: Date
): Promise<boolean> {
  const supabase = await createClient();
  const completedDate = date.toISOString().split('T')[0];

  const { data, error } = await (supabase as any)
    .from('habit_completions')
    .select('completed')
    .eq('habit_id', habitId)
    .eq('completed_date', completedDate)
    .single();

  if (error || !data) {
    return false;
  }

  return data.completed;
}

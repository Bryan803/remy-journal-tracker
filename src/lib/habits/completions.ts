'use server';

import { actionError } from '@/lib/action-error';
import { withServerTiming } from '@/lib/server-timing';

import { createClient } from '@/lib/supabase/server';
import type { Habit, HabitCompletion } from '@/types/database';
import { addCalendarDays, assertDateKey, assertResultDateEditable, dateKeyFromDate, dateKeyFromTimestamp } from '@/lib/calendar-date';
import { isHabitDueOnDate } from '@/lib/habits/schedule-rules';
import { getCarryOverDateKey } from '@/lib/habits/carry-over';
import { HABIT_LATENESS_LOOKBACK_DAYS } from '@/lib/habits/lateness';
import { isHabitCompletionComplete } from '@/lib/habits/status';
import { loadUserBreaks } from '@/lib/breaks/server';
import { normalizeEntryNote } from '@/lib/entry-notes';
import { revalidateViews } from '@/lib/revalidate-views';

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
  /** Record for the habit's carried-over missed day (validated server-side); marks a complete entry completed_late. */
  late?: boolean;
  /**
   * Skip revalidation: the caller shows the result from its own client state and refreshes other views on the next
   * navigation (deferViewRefresh). Any revalidation in an action re-renders the current page in its response.
   */
  deferViewRefresh?: boolean;
}

export async function recordCompletion(params: RecordCompletionParams) {
  return withServerTiming('action:recordCompletion', () => saveCompletion(params));
}

async function saveCompletion(params: RecordCompletionParams) {
  const supabase = await createClient();
  const { habitId, dateKey, completed, value, inputText, inputImageUrl, completedTime, trackerResponse, trackerValue, late, deferViewRefresh } = params;
  assertDateKey(dateKey);
  const { data: claims, error: authError } = await supabase.auth.getClaims();
  const userId = claims?.claims.sub;
  if (authError || !userId) return { data: null, error: actionError('Unauthorized') };
  const [{ data: habit }, { data: profile }] = await Promise.all([
    (supabase as any).from('habits').select('*').eq('id', habitId).eq('user_id', userId).maybeSingle(),
    supabase.from('profiles').select('timezone').eq('id', userId).maybeSingle(),
  ]);
  const profileTimeZone = (profile as { timezone?: string } | null)?.timezone ?? 'UTC';
  const todayKey = dateKeyFromDate(new Date(), profileTimeZone);
  try { assertResultDateEditable(dateKey, todayKey); } catch (error) { return { data: null, error: actionError(error) }; }
  if (!habit || dateKey < dateKeyFromTimestamp(habit.created_at, profileTimeZone)) return { data: null, error: actionError('Habit is not applicable on this date') };
  const loadBreaks = () => loadUserBreaks(supabase, userId, addCalendarDays(todayKey, -HABIT_LATENESS_LOOKBACK_DAYS), todayKey);
  const loadExisting = (): Promise<{ data: HabitCompletion | null; error: unknown }> =>
    (supabase as any).from('habit_completions').select('*').eq('habit_id', habitId).eq('completed_date', dateKey).maybeSingle();
  if (late === true) {
    // Same rule as Home's getCarriedMiss, minus its "not done yet" check so a late entry can be edited or unticked.
    // Failed reads are rejected: the carried day might be a break day, or already done on time.
    const [breaks, existing] = await Promise.all([loadBreaks(), loadExisting()]);
    if (breaks.error || existing.error || getCarryOverDateKey(habit as Habit, todayKey, profileTimeZone, breaks.days) !== dateKey) {
      return { data: null, error: actionError('This day is not a carried-over day for this habit') };
    }
    const current = existing.data as HabitCompletion | null;
    if (current && current.completed_late !== true && isHabitCompletionComplete(habit as Habit, current)) {
      return { data: null, error: actionError('This day was already done on time') };
    }
  }
  const numericTracker = habit.type === 'tracker' && habit.tracker_mode === 'number';
  if (habit.type === 'tracker' && !numericTracker && typeof trackerResponse !== 'boolean') return { data: null, error: actionError('Choice trackers require an explicit response') };
  if (numericTracker && (typeof trackerValue !== 'number' || !Number.isFinite(trackerValue))) return { data: null, error: actionError('Number trackers require a finite numeric value') };
  const submittedAt = new Date().toISOString();
  const row = {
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
  };
  // Every save rewrites the flag. An incomplete entry is never late; late entries only exist before today.
  let completedLate = false;
  if (dateKey < todayKey && isHabitDueOnDate(habit, dateKey, profileTimeZone) && isHabitCompletionComplete(habit as Habit, { ...row, id: '', created_at: '', completed_late: false } as HabitCompletion)) {
    if (late === true) completedLate = true;
    else {
      // Normal save of a past day: editing a late entry keeps it late, and completing the current carried day from
      // another view (Day view, planner) counts as late too. An entry already done on time stays on time. Breaks are
      // read only when the date is the carried day ignoring breaks (breaks can only cancel it); on a failed break
      // read the carried-day rule is skipped rather than failing the save.
      const maybeCarried = habit.carry_over === true && getCarryOverDateKey(habit as Habit, todayKey, profileTimeZone) === dateKey;
      const [existing, breaks] = await Promise.all([loadExisting(), maybeCarried ? loadBreaks() : null]);
      // A failed read of the existing entry writes on time, as before carry-over.
      const current = existing.data;
      if (existing.error) completedLate = false;
      else if (current?.completed_late === true) completedLate = true;
      else if (!(current && isHabitCompletionComplete(habit as Habit, current))) {
        completedLate = Boolean(breaks && !breaks.error && getCarryOverDateKey(habit as Habit, todayKey, profileTimeZone, breaks.days) === dateKey);
      }
    }
  }

  const { data, error } = await (supabase as any)
    .from('habit_completions')
    .upsert(
      { ...row, completed_late: completedLate },
      {
        onConflict: 'habit_id,completed_date',
      }
    )
    .select()
    .single();

  if (!error && !deferViewRefresh) revalidateViews('habitResults');
  return { data, error };
}

export async function updateHabitCompletionNote(habitId: string, dateKey: string, value: string) {
  const supabase = await createClient();
  assertDateKey(dateKey);
  const { data: claims, error: authError } = await supabase.auth.getClaims();
  const userId = claims?.claims.sub;
  if (authError || !userId) return { data: null, error: actionError('Unauthorized') };
  const [{ data: habit }, { data: profile }] = await Promise.all([
    (supabase as any).from('habits').select('*').eq('id', habitId).eq('user_id', userId).maybeSingle(),
    supabase.from('profiles').select('timezone').eq('id', userId).maybeSingle(),
  ]);
  const timeZone = (profile as { timezone?: string } | null)?.timezone ?? 'UTC';
  try {
    assertResultDateEditable(dateKey, dateKeyFromDate(new Date(), timeZone));
    if (!habit || dateKey < dateKeyFromTimestamp(habit.created_at, timeZone)) throw new Error('Habit is not applicable on this date');
    const note = normalizeEntryNote(value);
    const { data, error } = await (supabase as any).from('habit_completions').upsert(
      { habit_id: habitId, completed_date: dateKey, note },
      { onConflict: 'habit_id,completed_date' },
    ).select().single();
    if (!error) revalidateViews('habitResults');
    return { data: data as HabitCompletion | null, error };
  } catch (error) {
    return { data: null, error: actionError(error) };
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

  if (!error) revalidateViews('habitResults');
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

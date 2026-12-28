import { assertDateKey, localDayIntervalUtc } from '@/lib/calendar-date';
import {
  createCalendarRangeData,
  reminderDateKeys,
  type CalendarRangeData,
} from '@/lib/calendar-range';
import { loadUserBreaks } from '@/lib/breaks/server';
import { isPrivacyUnlocked } from '@/lib/privacy';
import { loadProfileForUser } from '@/lib/auth/current';
import { loadStatisticsCompletions } from '@/lib/stats/completion-reads';
import { loadStatisticsTaskRows } from '@/lib/stats/task-reads';
import type { createClient } from '@/lib/supabase/server';
import type { Habit } from '@/types/database';

type ServerSupabaseClient = Awaited<ReturnType<typeof createClient>>;

export interface CalendarProfileOverride {
  timeZone: string;
  failureThreshold: number;
}

interface CalendarRangeRequest {
  supabase: ServerSupabaseClient;
  userId: string;
  startDateKey: string;
  endDateKey: string;
  profileOverride?: CalendarProfileOverride;
  includePrivateOverride?: boolean;
}

/**
 * Loads a calendar range for an already authenticated request. Keeping the
 * authenticated client in the caller avoids repeating session verification
 * when a page needs the same range loader as the client-side calendar action.
 */
export async function loadCalendarRangeForUser({
  supabase,
  userId,
  startDateKey,
  endDateKey,
  profileOverride,
  includePrivateOverride,
}: CalendarRangeRequest): Promise<CalendarRangeData> {
  assertDateKey(startDateKey);
  assertDateKey(endDateKey);
  if (startDateKey > endDateKey) {
    throw new Error('Calendar range start must not be after its end.');
  }

  const [{ data: profile }, includePrivate] = await Promise.all([
    profileOverride ? Promise.resolve({ data: null }) : loadProfileForUser(supabase, userId),
    includePrivateOverride === undefined ? isPrivacyUnlocked() : Promise.resolve(includePrivateOverride),
  ]);

  const timeZone = profileOverride?.timeZone ?? profile?.timezone ?? 'UTC';
  const failureThreshold =
    profileOverride?.failureThreshold ?? profile?.calendar_failure_threshold ?? 65;
  const { start: remindersStart } = localDayIntervalUtc(startDateKey, timeZone);
  const { end: remindersEnd } = localDayIntervalUtc(endDateKey, timeZone);

  let habitsQuery = supabase
    .from('habits')
    .select('*, categories (*)')
    .eq('user_id', userId)
    .eq('is_active', true)
    .order('name');
  let journalsQuery = supabase
    .from('journal_entries')
    .select('entry_date')
    .eq('user_id', userId)
    .gte('entry_date', startDateKey)
    .lte('entry_date', endDateKey);
  let remindersQuery = supabase
    .from('notes')
    .select('reminder_at')
    .eq('user_id', userId)
    .eq('type', 'reminder')
    .eq('is_completed', false)
    .eq('is_dismissed', false)
    .gte('reminder_at', remindersStart)
    .lt('reminder_at', remindersEnd);

  if (!includePrivate) {
    habitsQuery = habitsQuery.eq('is_private', false);
    journalsQuery = journalsQuery.eq('is_private', false);
    remindersQuery = remindersQuery.eq('is_private', false);
  }

  const [
    habitsResult,
    completionsResult,
    taskRows,
    journalsResult,
    remindersResult,
    loadedBreaks,
    plannedResult,
  ] = await Promise.all([
    habitsQuery,
    loadStatisticsCompletions(supabase, { userId, startDateKey, endDateKey, includePrivate }),
    loadStatisticsTaskRows(supabase, userId, endDateKey),
    journalsQuery,
    remindersQuery,
    loadUserBreaks(supabase, userId, startDateKey, endDateKey),
    supabase.from('planner_blocks').select('habit_id,start_date').eq('user_id', userId).eq('is_enabled', true).eq('is_one_off', true).gte('start_date', startDateKey).lte('start_date', endDateKey),
  ]);

  const visibleHabits = (habitsResult.data ?? []) as Habit[];
  const visibleHabitIds = new Set(visibleHabits.map((habit) => habit.id));

  const plannedHabitIdsByDate: Record<string, string[]> = {};
  for (const block of (plannedResult.data ?? []) as { habit_id: string | null; start_date: string }[]) {
    if (block.habit_id && visibleHabitIds.has(block.habit_id)) {
      const ids = plannedHabitIdsByDate[block.start_date] ??= [];
      if (!ids.includes(block.habit_id)) ids.push(block.habit_id);
    }
  }
  return { ...createCalendarRangeData(
    { startDateKey, endDateKey, timeZone, failureThreshold },
    {
      habits: visibleHabits,
      completions: (completionsResult.data ?? []).filter(
        (completion) => visibleHabitIds.has(completion.habit_id)
      ),
      dayTasks: taskRows.dayTasks.data ?? [],
      dayTaskStates: taskRows.taskStates.data ?? [],
      assignmentEvents: taskRows.assignmentEvents.data ?? [],
      journalDates: (journalsResult.data ?? []).map(
        (entry: { entry_date: string }) => entry.entry_date
      ),
      reminderDates: reminderDateKeys(
        (remindersResult.data ?? []).map(
          (reminder: { reminder_at: string | null }) => reminder.reminder_at
        ),
        startDateKey,
        endDateKey,
        timeZone
      ),
      breakDays: [...loadedBreaks.days],
    }
  ), plannedHabitIdsByDate, breaks: loadedBreaks.breaks };
}

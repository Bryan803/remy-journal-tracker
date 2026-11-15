import { assertDateKey, localDayIntervalUtc } from '@/lib/calendar-date';
import {
  createCalendarRangeData,
  reminderDateKeys,
  type CalendarRangeData,
} from '@/lib/calendar-range';
import { loadUserBreaks } from '@/lib/breaks/server';
import { isPrivacyUnlocked } from '@/lib/privacy';
import type { createClient } from '@/lib/supabase/server';
import type {
  DayTask,
  DayTaskAssignmentEvent,
  DayTaskState,
  Habit,
  HabitCompletion,
  Profile,
} from '@/types/database';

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
}: CalendarRangeRequest): Promise<CalendarRangeData> {
  assertDateKey(startDateKey);
  assertDateKey(endDateKey);
  if (startDateKey > endDateKey) {
    throw new Error('Calendar range start must not be after its end.');
  }

  let profile: Pick<Profile, 'timezone' | 'calendar_failure_threshold'> | null = null;
  if (!profileOverride) {
    const { data: profileData } = await supabase
      .from('profiles')
      .select('timezone, calendar_failure_threshold')
      .eq('id', userId)
      .maybeSingle();
    profile = profileData as Pick<Profile, 'timezone' | 'calendar_failure_threshold'> | null;
  }

  const timeZone = profileOverride?.timeZone ?? profile?.timezone ?? 'UTC';
  const failureThreshold =
    profileOverride?.failureThreshold ?? profile?.calendar_failure_threshold ?? 65;
  const includePrivate = await isPrivacyUnlocked();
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
    dayTasksResult,
    dayTaskStatesResult,
    assignmentEventsResult,
    journalsResult,
    remindersResult,
    loadedBreaks,
  ] = await Promise.all([
    habitsQuery,
    supabase
      .from('habit_completions')
      .select('*, habits!inner(user_id)')
      .eq('habits.user_id', userId)
      .gte('completed_date', startDateKey)
      .lte('completed_date', endDateKey),
    supabase
      .from('day_tasks')
      .select('*')
      .eq('user_id', userId)
      .order('task_date')
      .order('created_at'),
    supabase
      .from('day_task_states')
      .select('*')
      .eq('user_id', userId)
      .lte('state_date', endDateKey)
      .order('state_date'),
    supabase
      .from('day_task_assignment_events')
      .select('*')
      .eq('user_id', userId)
      .lt('effective_at', remindersEnd)
      .order('effective_at'),
    journalsQuery,
    remindersQuery,
    loadUserBreaks(supabase, userId, startDateKey, endDateKey),
  ]);

  const visibleHabits = (habitsResult.data ?? []) as Habit[];
  const visibleHabitIds = new Set(visibleHabits.map((habit) => habit.id));

  return createCalendarRangeData(
    { startDateKey, endDateKey, timeZone, failureThreshold },
    {
      habits: visibleHabits,
      completions: ((completionsResult.data ?? []) as HabitCompletion[]).filter(
        (completion) => visibleHabitIds.has(completion.habit_id)
      ),
      dayTasks: (dayTasksResult.data ?? []) as DayTask[],
      dayTaskStates: (dayTaskStatesResult.data ?? []) as DayTaskState[],
      assignmentEvents: (assignmentEventsResult.data ?? []) as DayTaskAssignmentEvent[],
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
  );
}

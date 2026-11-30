import { getCurrentProfile } from '@/lib/auth/current';
import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { addCalendarDays, assertDateKey, dateKeyFromDate, localDayIntervalUtc } from '@/lib/calendar-date';
import { breakLookbackStart, loadUserBreaks } from '@/lib/breaks/server';
import { calculateDailyProgress, getCarryoverDayTasksAsOf, getTaskAssignmentDateAsOf } from '@/lib/daily-progress';
import { getHabitsDueOnDate } from '@/lib/habits/schedule-rules';
import { loadHabitLatenessHistory } from '@/lib/habits/lateness-history';
import { isPrivacyUnlocked } from '@/lib/privacy';
import { applyDayTaskStatesAsOf } from '@/lib/day-tasks/state';
import type { Category, DayTask, DayTaskAssignmentEvent, DayTaskState, Habit, HabitCompletion, JournalEntry, Note, Profile } from '@/types/database';

/** The break covering the selected date, for the mark/remove controls. */
export interface DayBreakRecord { id: string; start: string; end: string; label: string | null }

export type DayDetailHabit = Habit & { categories: Category | null };

export interface DayDetailData {
  userId: string;
  dateKey: string;
  todayKey: string;
  timeZone: string;
  habits: DayDetailHabit[];
  completions: HabitCompletion[];
  /**
   * Completions from habitLatenessHistoryStart(todayKey) through todayKey for the listed habits (streak chips, and
   * Late badges when the date is today). Undefined when the read failed: no chips or badges rather than guesses.
   */
  lateHistory?: HabitCompletion[];
  assignedTasks: DayTask[];
  carryoverTasks: DayTask[];
  reminders: Note[];
  overdueReminders: Note[];
  journalEntry: JournalEntry | null;
  journalLocked: boolean;
  progress: ReturnType<typeof calculateDailyProgress>;
  /** Break day keys around this date (lateness lookback through the end of its week), sorted. */
  breakDays: string[];
  /** The break covering `dateKey`, or null when the date is not on a break. */
  breakRecord: DayBreakRecord | null;
}

export function coveringBreak(breaks: readonly { id: string; start_date: string; end_date: string; label: string | null }[], dateKey: string): DayBreakRecord | null {
  const found = breaks.find((item) => item.start_date <= dateKey && dateKey <= item.end_date);
  return found ? { id: found.id, start: found.start_date, end: found.end_date, label: found.label } : null;
}

/** The single server-side source for normalized selected-day data. */
export async function loadDayDetail(dateKey: string): Promise<DayDetailData> {
  assertDateKey(dateKey);
  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  const userId = claims?.claims.sub;
  if (!userId) redirect('/login');

  const { data: profileData } = await getCurrentProfile();
  const timeZone = (profileData as Pick<Profile, 'timezone'> | null)?.timezone ?? 'UTC';
  const todayKey = dateKeyFromDate(new Date(), timeZone);
  const { start, end } = localDayIntervalUtc(dateKey, timeZone);
  const activeReminders = () => supabase.from('notes').select('*').eq('user_id', userId).eq('type', 'reminder').eq('is_completed', false).eq('is_dismissed', false).eq('is_private', false);

  const earliest = dateKey < todayKey ? dateKey : todayKey;
  const weekEnd = addCalendarDays(dateKey, 6);
  const [habitsResult, completionsResult, allTasksResult, taskStatesResult, assignmentEventsResult, remindersResult, overdueResult, journalResult, unlocked, breaks, lateHistoryRows] = await Promise.all([
    supabase.from('habits').select('*, categories (*)').eq('user_id', userId).eq('is_active', true).eq('is_private', false).order('name'),
    supabase.from('habit_completions').select('*, habits!inner(user_id)').eq('habits.user_id', userId).eq('completed_date', dateKey),
    supabase.from('day_tasks').select('*').eq('user_id', userId).order('task_date').order('created_at'),
    supabase.from('day_task_states').select('*').eq('user_id', userId).lte('state_date', dateKey).order('state_date'),
    supabase.from('day_task_assignment_events').select('*').eq('user_id', userId).lt('effective_at', end).order('effective_at'),
    activeReminders().gte('reminder_at', start).lt('reminder_at', end).order('reminder_at'),
    dateKey === todayKey ? activeReminders().lt('reminder_at', start).order('reminder_at') : Promise.resolve({ data: [] }),
    supabase.from('journal_entries').select('*').eq('user_id', userId).eq('entry_date', dateKey).maybeSingle(),
    isPrivacyUnlocked(),
    // Also covers the lateness history window below (it starts after breakLookbackStart(earliest)).
    loadUserBreaks(supabase, userId, breakLookbackStart(earliest), weekEnd > todayKey ? weekEnd : todayKey),
    loadHabitLatenessHistory(supabase, userId, todayKey),
  ]);

  const habits = (habitsResult.data ?? []) as DayDetailHabit[];
  const completions = (completionsResult.data ?? []) as HabitCompletion[];
  // Same privacy filter as Home: only completions of the habits this view lists.
  const visibleHabitIds = new Set(habits.map((habit) => habit.id));
  const lateHistory = lateHistoryRows?.filter((completion) => visibleHabitIds.has(completion.habit_id));
  const assignmentEvents = (assignmentEventsResult.data ?? []) as DayTaskAssignmentEvent[];
  const resolvedTasks = ((allTasksResult.data ?? []) as DayTask[]).flatMap((task) => {
    const assignmentDate = getTaskAssignmentDateAsOf(task, assignmentEvents, dateKey, timeZone);
    return assignmentDate ? [{ ...task, task_date: assignmentDate }] : [];
  });
  const tasksAsOfDate = applyDayTaskStatesAsOf(resolvedTasks, (taskStatesResult.data ?? []) as DayTaskState[], dateKey);
  const assignedTasks = tasksAsOfDate.filter((task) => task.task_date === dateKey);
  const carryoverTasks = getCarryoverDayTasksAsOf(tasksAsOfDate, dateKey, timeZone);
  const journalEntry = (journalResult.data ?? null) as JournalEntry | null;
  const visibleJournalEntry = journalEntry?.is_private && !unlocked ? null : journalEntry;
  // Listed without breaks: on a break day these stay available for optional logging, while progress skips the day.
  const applicableHabits = getHabitsDueOnDate(habits, dateKey, timeZone) as DayDetailHabit[];
  const progress = calculateDailyProgress({ dateKey, timeZone, habits, completions, dayTasks: assignedTasks, breakDays: breaks.days });

  return {
    userId, dateKey, todayKey, timeZone, habits: applicableHabits, completions, lateHistory, assignedTasks, carryoverTasks,
    reminders: (remindersResult.data ?? []) as Note[], overdueReminders: (overdueResult.data ?? []) as Note[],
    journalEntry: visibleJournalEntry, journalLocked: Boolean(journalEntry?.is_private && !unlocked), progress,
    breakDays: [...breaks.days].sort(), breakRecord: coveringBreak(breaks.breaks, dateKey),
  };
}

import { getCurrentProfile } from '@/lib/auth/current';
import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { addCalendarDays, assertDateKey, dateKeyFromDate, localDayIntervalUtc } from '@/lib/calendar-date';
import { breakLookbackStart, loadUserBreaks } from '@/lib/breaks/server';
import { calculateDailyProgress, getCarryoverDayTasksAsOf, getTaskAssignmentDateAsOf } from '@/lib/daily-progress';
import { isHabitCompletionComplete } from '@/lib/habits/status';
import { isHabitAvailableOnDate, startOfMondayWeek } from '@/lib/habits/schedule-rules';
import { loadHabitLatenessHistory } from '@/lib/habits/lateness-history';
import { isPrivacyUnlocked } from '@/lib/privacy';
import { applyDayTaskStatesAsOf } from '@/lib/day-tasks/state';
import { loadStatisticsCompletions } from '@/lib/stats/completion-reads';
import { loadStatisticsTaskRows } from '@/lib/stats/task-reads';
import type { Category, DayTask, Habit, HabitCompletion, JournalEntry, Note, Profile } from '@/types/database';

/** The break covering the selected date, for the mark/remove controls. */
interface DayBreakRecord { id: string; start: string; end: string; label: string | null }

type DayDetailHabit = Habit & { categories: Category | null };

export interface DayDetailData {
  plannedHabitIds?: string[];
  userId: string;
  dateKey: string;
  todayKey: string;
  timeZone: string;
  habits: DayDetailHabit[];
  /** The listed habits' completions for the whole Monday to Sunday week of `dateKey`: weekly counts need it. */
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
  const weekStart = startOfMondayWeek(dateKey);
  const weekEnd = addCalendarDays(dateKey, 6);
  const [habitsResult, completionsResult, taskRows, remindersResult, overdueResult, journalResult, unlocked, breaks, lateHistoryRows, { data: plannedBlocks }] = await Promise.all([
    supabase.from('habits').select('*, categories (*)').eq('user_id', userId).eq('is_active', true).eq('is_private', false).order('name'),
    loadStatisticsCompletions(supabase, { userId, startDateKey: weekStart, endDateKey: addCalendarDays(weekStart, 6), includePrivate: false }),
    loadStatisticsTaskRows(supabase, userId, dateKey),
    activeReminders().gte('reminder_at', start).lt('reminder_at', end).order('reminder_at'),
    dateKey === todayKey ? activeReminders().lt('reminder_at', start).order('reminder_at') : Promise.resolve({ data: [] }),
    supabase.from('journal_entries').select('*').eq('user_id', userId).eq('entry_date', dateKey).maybeSingle(),
    isPrivacyUnlocked(),
    // Also covers the lateness history window below (it starts after breakLookbackStart(earliest)).
    loadUserBreaks(supabase, userId, breakLookbackStart(earliest), weekEnd > todayKey ? weekEnd : todayKey),
    loadHabitLatenessHistory(supabase, userId, todayKey),
    supabase.from('planner_blocks').select('habit_id').eq('user_id', userId).eq('is_enabled', true).eq('is_one_off', true).eq('start_date', dateKey),
  ]);

  const habits = (habitsResult.data ?? []) as DayDetailHabit[];
  const plannedIds = new Set(((plannedBlocks ?? []) as { habit_id: string | null }[]).map((block) => block.habit_id));
  const plannedHabitIds = habits.filter((habit) => plannedIds.has(habit.id)).map((habit) => habit.id);
  // Same privacy filter as Home: only completions of the habits this view lists.
  const visibleHabitIds = new Set(habits.map((habit) => habit.id));
  const completions = (completionsResult.data ?? []).filter((completion) => visibleHabitIds.has(completion.habit_id));
  const lateHistory = lateHistoryRows?.filter((completion) => visibleHabitIds.has(completion.habit_id));
  const assignmentEvents = taskRows.assignmentEvents.data ?? [];
  const resolvedTasks = (taskRows.dayTasks.data ?? []).flatMap((task) => {
    const assignmentDate = getTaskAssignmentDateAsOf(task, assignmentEvents, dateKey, timeZone);
    return assignmentDate ? [{ ...task, task_date: assignmentDate }] : [];
  });
  const tasksAsOfDate = applyDayTaskStatesAsOf(resolvedTasks, taskRows.taskStates.data ?? [], dateKey);
  const assignedTasks = tasksAsOfDate.filter((task) => task.task_date === dateKey);
  const carryoverTasks = getCarryoverDayTasksAsOf(tasksAsOfDate, dateKey, timeZone);
  const journalEntry = (journalResult.data ?? null) as JournalEntry | null;
  const visibleJournalEntry = journalEntry?.is_private && !unlocked ? null : journalEntry;
  // Listed without breaks: on a break day these stay available for optional logging, while progress skips the day.
  // Includes weekly quota habits, which progress leaves out of the daily score.
  const applicableHabits = habits.filter((habit) => isHabitAvailableOnDate(habit, dateKey, timeZone) || plannedIds.has(habit.id) || completions.some((entry) => entry.completed_date === dateKey && entry.habit_id === habit.id && isHabitCompletionComplete(habit, entry)));
  const progress = calculateDailyProgress({ dateKey, timeZone, habits, completions, dayTasks: assignedTasks, breakDays: breaks.days });

  return {
    userId, dateKey, todayKey, timeZone, habits: applicableHabits, plannedHabitIds, completions, lateHistory, assignedTasks, carryoverTasks,
    reminders: (remindersResult.data ?? []) as Note[], overdueReminders: (overdueResult.data ?? []) as Note[],
    journalEntry: visibleJournalEntry, journalLocked: Boolean(journalEntry?.is_private && !unlocked), progress,
    breakDays: [...breaks.days].sort(), breakRecord: coveringBreak(breaks.breaks, dateKey),
  };
}

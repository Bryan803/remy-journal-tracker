import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { assertDateKey, dateKeyFromDate, localDayIntervalUtc } from '@/lib/calendar-date';
import { calculateDailyProgress, getCarryoverDayTasksAsOf, getTaskAssignmentDateAsOf } from '@/lib/daily-progress';
import { getHabitsDueOnDate } from '@/lib/habits/schedule-rules';
import { isPrivacyUnlocked } from '@/lib/privacy';
import { applyDayTaskStatesAsOf } from '@/lib/day-tasks/state';
import type { Category, DayTask, DayTaskAssignmentEvent, DayTaskState, Habit, HabitCompletion, JournalEntry, Note, Profile } from '@/types/database';

export type DayDetailHabit = Habit & { categories: Category | null };

export interface DayDetailData {
  userId: string;
  dateKey: string;
  todayKey: string;
  timeZone: string;
  habits: DayDetailHabit[];
  completions: HabitCompletion[];
  assignedTasks: DayTask[];
  carryoverTasks: DayTask[];
  reminders: Note[];
  overdueReminders: Note[];
  journalEntry: JournalEntry | null;
  journalLocked: boolean;
  progress: ReturnType<typeof calculateDailyProgress>;
}

/** The single server-side source for normalized selected-day data. */
export async function loadDayDetail(dateKey: string): Promise<DayDetailData> {
  assertDateKey(dateKey);
  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  const userId = claims?.claims.sub;
  if (!userId) redirect('/login');

  const { data: profileData } = await supabase.from('profiles').select('timezone').eq('id', userId).maybeSingle();
  const timeZone = (profileData as Pick<Profile, 'timezone'> | null)?.timezone ?? 'UTC';
  const todayKey = dateKeyFromDate(new Date(), timeZone);
  const { start, end } = localDayIntervalUtc(dateKey, timeZone);
  const activeReminders = () => supabase.from('notes').select('*').eq('user_id', userId).eq('type', 'reminder').eq('is_completed', false).eq('is_dismissed', false).eq('is_private', false);

  const [habitsResult, completionsResult, allTasksResult, taskStatesResult, assignmentEventsResult, remindersResult, overdueResult, journalResult, unlocked] = await Promise.all([
    supabase.from('habits').select('*, categories (*)').eq('user_id', userId).eq('is_active', true).eq('is_private', false).order('name'),
    supabase.from('habit_completions').select('*, habits!inner(user_id)').eq('habits.user_id', userId).eq('completed_date', dateKey),
    supabase.from('day_tasks').select('*').eq('user_id', userId).order('task_date').order('created_at'),
    supabase.from('day_task_states').select('*').eq('user_id', userId).lte('state_date', dateKey).order('state_date'),
    supabase.from('day_task_assignment_events').select('*').eq('user_id', userId).lt('effective_at', end).order('effective_at'),
    activeReminders().gte('reminder_at', start).lt('reminder_at', end).order('reminder_at'),
    dateKey === todayKey ? activeReminders().lt('reminder_at', start).order('reminder_at') : Promise.resolve({ data: [] }),
    supabase.from('journal_entries').select('*').eq('user_id', userId).eq('entry_date', dateKey).maybeSingle(),
    isPrivacyUnlocked(),
  ]);

  const habits = (habitsResult.data ?? []) as DayDetailHabit[];
  const completions = (completionsResult.data ?? []) as HabitCompletion[];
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
  const applicableHabits = getHabitsDueOnDate(habits, dateKey, timeZone) as DayDetailHabit[];
  const progress = calculateDailyProgress({ dateKey, timeZone, habits, completions, dayTasks: assignedTasks });

  return {
    userId, dateKey, todayKey, timeZone, habits: applicableHabits, completions, assignedTasks, carryoverTasks,
    reminders: (remindersResult.data ?? []) as Note[], overdueReminders: (overdueResult.data ?? []) as Note[],
    journalEntry: visibleJournalEntry, journalLocked: Boolean(journalEntry?.is_private && !unlocked), progress,
  };
}

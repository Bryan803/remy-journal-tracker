import { redirect } from 'next/navigation';
import { StatisticsDashboard } from '@/components/stats/StatisticsDashboard';
import { createClient } from '@/lib/supabase/server';
import { isPrivacyUnlocked } from '@/lib/privacy';
import { dateKeyFromDate } from '@/lib/calendar-date';
import { breakLookbackStart, loadUserBreaks } from '@/lib/breaks/server';
import { buildStatisticsAnalyticsModel, filterHabitsForScope, previousPeriodRange, type StatisticsHabit } from '@/lib/stats';
import { completionsByHour } from '@/lib/stats/by-hour';
import { resolveStatisticsFilters, validateStatisticsScope } from '@/lib/stats/filters';
import { applyDayTaskStatesAsOf } from '@/lib/day-tasks/state';
import { getDayTaskCompletionDate, getTaskAssignmentDateAsOf } from '@/lib/daily-progress';
import type { Category, DayTask, DayTaskAssignmentEvent, DayTaskState, Habit, HabitCompletion, Profile, Task } from '@/types/database';

export const dynamic = 'force-dynamic';

type StatisticsSearchParams = Record<string, string | string[] | undefined>;
type HabitWithCategory = Habit & { categories: Pick<Category, 'id' | 'name' | 'color'> | null };

export default async function StatsPage({ searchParams }: { searchParams: Promise<StatisticsSearchParams> }) {
  const supabase = await createClient();
  const { data: claimsData } = await supabase.auth.getClaims();
  const userId = claimsData?.claims.sub;
  if (!userId) redirect('/login');

  const profileResult = await supabase.from('profiles').select('timezone, calendar_failure_threshold').eq('id', userId).maybeSingle();
  const profile = profileResult.data as Pick<Profile, 'timezone' | 'calendar_failure_threshold'> | null;
  const timeZone = profile?.timezone ?? 'UTC';
  const endDateKey = dateKeyFromDate(new Date(), timeZone);
  const [params, includePrivate] = await Promise.all([searchParams, isPrivacyUnlocked()]);
  const requestedFilters = resolveStatisticsFilters(params, endDateKey);

  let habitsQuery = supabase
    .from('habits')
    .select('*, categories (id, name, color)')
    .eq('user_id', userId)
    .eq('is_active', true)
    .order('name');
  if (!includePrivate) habitsQuery = habitsQuery.eq('is_private', false);

  let completionsQuery = supabase
    .from('habit_completions')
    .select('*, habits!inner (user_id, is_private)')
    .eq('habits.user_id', userId)
    .gte('completed_date', requestedFilters.range.startDateKey)
    .lte('completed_date', requestedFilters.range.endDateKey);
  completionsQuery = completionsQuery.gte('completed_date', previousPeriodRange(requestedFilters.range.startDateKey, requestedFilters.range.endDateKey).startDateKey);
  if (!includePrivate) completionsQuery = completionsQuery.eq('habits.is_private', false);

  // Breaks from the streak lookback (or the comparison period, if earlier) through the range end.
  const previousStart = previousPeriodRange(requestedFilters.range.startDateKey, requestedFilters.range.endDateKey).startDateKey;
  const lookbackStart = breakLookbackStart(requestedFilters.range.endDateKey);
  const [habitsResult, completionsResult, dayTasksResult, taskStatesResult, assignmentEventsResult, listTasksResult, breaks] = await Promise.all([
    habitsQuery,
    completionsQuery,
    supabase.from('day_tasks').select('*').eq('user_id', userId).order('task_date'),
    supabase.from('day_task_states').select('*').eq('user_id', userId).lte('state_date', requestedFilters.range.endDateKey).order('state_date'),
    supabase.from('day_task_assignment_events').select('*').eq('user_id', userId).order('effective_at'),
    supabase
      .from('tasks')
      .select('id, completed_at')
      .eq('user_id', userId)
      .gte('completed_at', utcBound(previousStart, -1))
      .lte('completed_at', utcBound(requestedFilters.range.endDateKey, 2)),
    loadUserBreaks(supabase, userId, previousStart < lookbackStart ? previousStart : lookbackStart, requestedFilters.range.endDateKey),
  ]);

  const habits = ((habitsResult.data ?? []) as unknown as HabitWithCategory[]).map((habit): StatisticsHabit => ({
    ...habit,
    category: habit.categories,
  }));
  const categories = uniqueCategories(habits);
  const scope = validateStatisticsScope(
    requestedFilters.scope,
    new Set(habits.map((habit) => habit.id)),
    new Set(categories.map((category) => category.id))
  );
  const assignmentEvents = (assignmentEventsResult.data ?? []) as DayTaskAssignmentEvent[];
  const resolvedTasks = ((dayTasksResult.data ?? []) as DayTask[]).flatMap((task) => {
    const assignmentDate = getTaskAssignmentDateAsOf(task, assignmentEvents, requestedFilters.range.endDateKey, timeZone);
    return assignmentDate ? [{ ...task, task_date: assignmentDate }] : [];
  });
  const dayTasks = applyDayTaskStatesAsOf(resolvedTasks, (taskStatesResult.data ?? []) as DayTaskState[], requestedFilters.range.endDateKey)
    .filter((task) => task.task_date <= requestedFilters.range.endDateKey);
  const model = buildStatisticsAnalyticsModel({
    habits,
    completions: (completionsResult.data ?? []) as HabitCompletion[],
    dayTasks,
    range: requestedFilters.range,
    scope,
    timeZone,
    breakDays: breaks.days,
    // A failed tasks read shows "unavailable", not a misleading 0.
    listTasks: listTasksResult.error ? null : {
      tasks: (listTasksResult.data ?? []) as Pick<Task, 'id' | 'completed_at'>[],
      linked: dayTasks.flatMap((task) => (task.source_task_id ? [{ taskId: task.source_task_id, completedOn: getDayTaskCompletionDate(task, timeZone) ?? null }] : [])),
    },
  });
  const selectedHabit = scope.kind === 'habit' ? habits.find((habit) => habit.id === scope.id) : undefined;
  const habitEntryLog = selectedHabit ? {
    habit: selectedHabit,
    entries: ((await supabase.from('habit_completions').select('*').eq('habit_id', selectedHabit.id).order('completed_date', { ascending: false })).data ?? []) as HabitCompletion[],
    timeZone,
  } : null;

  const scopedHabitIds = new Set(filterHabitsForScope(habits, scope).map((habit) => habit.id));
  const completionsInRange = ((completionsResult.data ?? []) as HabitCompletion[]).filter(
    (completion) =>
      scopedHabitIds.has(completion.habit_id) &&
      completion.completed_date >= requestedFilters.range.startDateKey &&
      completion.completed_date <= requestedFilters.range.endDateKey
  );
  const hourly = completionsByHour(completionsInRange, timeZone);

  return <StatisticsDashboard model={model} habits={habits} categories={categories} privacyLocked={!includePrivate} habitEntryLog={habitEntryLog} todayDateKey={endDateKey} failureThreshold={profile?.calendar_failure_threshold ?? 65} completionsByHour={hourly} />;
}

function uniqueCategories(habits: readonly StatisticsHabit[]) {
  const categories = new Map<string, Pick<Category, 'id' | 'name' | 'color'>>();
  for (const habit of habits) if (habit.category) categories.set(habit.category.id, habit.category);
  return [...categories.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/** UTC midnight of a date key shifted by whole days; padded so exact filtering can happen in the profile time zone. */
function utcBound(dateKey: string, offsetDays: number) {
  const date = new Date(`${dateKey}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + offsetDays);
  return date.toISOString();
}

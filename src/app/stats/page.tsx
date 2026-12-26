import { getCurrentProfile, getCurrentUserClaims } from '@/lib/auth/current';
import { withServerTimingPage } from '@/lib/server-timing';
import { redirect } from 'next/navigation';
import { StatisticsDashboard } from '@/components/stats/StatisticsDashboard';
import { createClient } from '@/lib/supabase/server';
import { isPrivacyUnlocked } from '@/lib/privacy';
import { dateKeyFromDate } from '@/lib/calendar-date';
import { breakLookbackStart, loadUserBreaks } from '@/lib/breaks/server';
import { habitLatenessHistoryStart } from '@/lib/habits/lateness';
import { buildStatisticsAnalyticsModel, filterHabitsForScope, previousPeriodRange, statisticsWeekEnd, type StatisticsHabit } from '@/lib/stats';
import { completionsByHour } from '@/lib/stats/by-hour';
import { resolveStatisticsFilters, validateStatisticsScope } from '@/lib/stats/filters';
import { loadHabitEntryLog, loadStatisticsCompletions } from '@/lib/stats/completion-reads';
import { loadStatisticsListTasks, loadStatisticsTaskRows } from '@/lib/stats/task-reads';
import { applyDayTaskStatesAsOf } from '@/lib/day-tasks/state';
import { getDayTaskCompletionDate, getTaskAssignmentDateAsOf } from '@/lib/daily-progress';
import type { Category, DayTask, DayTaskAssignmentEvent, DayTaskState, Habit, HabitCompletion, Profile } from '@/types/database';

export const dynamic = 'force-dynamic';

type StatisticsSearchParams = Record<string, string | string[] | undefined>;
type HabitWithCategory = Habit & { categories: Pick<Category, 'id' | 'name' | 'color'> | null };

async function StatsPage({ searchParams }: { searchParams: Promise<StatisticsSearchParams> }) {
  const [supabase, { data: claimsData }, profileResult, params, includePrivate] = await Promise.all([
    createClient(), getCurrentUserClaims(), getCurrentProfile(), searchParams, isPrivacyUnlocked(),
  ]);
  const userId = claimsData?.claims.sub;
  if (!userId) redirect('/login');

  const profile = profileResult.data as Pick<Profile, 'timezone' | 'calendar_failure_threshold'> | null;
  const timeZone = profile?.timezone ?? 'UTC';
  const endDateKey = dateKeyFromDate(new Date(), timeZone);
  const requestedFilters = resolveStatisticsFilters(params, endDateKey);

  let habitsQuery = supabase
    .from('habits')
    .select('*, categories (id, name, color)')
    .eq('user_id', userId)
    .order('name');
  if (!includePrivate) habitsQuery = habitsQuery.eq('is_private', false);

  // Breaks from the streak lookback (or the comparison period, if earlier).
  const previousStart = previousPeriodRange(requestedFilters.range.startDateKey, requestedFilters.range.endDateKey).startDateKey;
  const lookbackStart = breakLookbackStart(requestedFilters.range.endDateKey);
  // Completions also reach back over the streak chips' history window, so the current streak matches them.
  const streakHistoryStart = habitLatenessHistoryStart(requestedFilters.range.endDateKey);
  const completionsStart = streakHistoryStart < previousStart ? streakHistoryStart : previousStart;
  // Weekly quotas are judged on whole weeks, so both reads go on to the Sunday of the range's last week.
  const weekEnd = statisticsWeekEnd(requestedFilters.range.endDateKey);
  const [habitsResult, completionsResult, { dayTasks: dayTasksResult, taskStates: taskStatesResult, assignmentEvents: assignmentEventsResult }, listTasksResult, breaks] = await Promise.all([
    habitsQuery,
    loadStatisticsCompletions(supabase, {
      userId, startDateKey: completionsStart, endDateKey: weekEnd, includePrivate,
    }),
    loadStatisticsTaskRows(supabase, userId, requestedFilters.range.endDateKey),
    loadStatisticsListTasks(supabase, userId, utcBound(previousStart, -1), utcBound(requestedFilters.range.endDateKey, 2)),
    loadUserBreaks(supabase, userId, previousStart < lookbackStart ? previousStart : lookbackStart, weekEnd),
  ]);

  // An archived habit only shows in its own statistics, opened from its page.
  const habits = ((habitsResult.data ?? []) as unknown as HabitWithCategory[])
    .filter((habit) => habit.is_active || (requestedFilters.scope.kind === 'habit' && requestedFilters.scope.id === habit.id))
    .map((habit): StatisticsHabit => ({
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
    todayKey: endDateKey,
    // A failed tasks read shows "unavailable", not a misleading 0.
    listTasks: listTasksResult.error ? null : {
      tasks: listTasksResult.data,
      linked: dayTasks.flatMap((task) => (task.source_task_id ? [{ taskId: task.source_task_id, completedOn: getDayTaskCompletionDate(task, timeZone) ?? null }] : [])),
    },
  });
  const selectedHabit = scope.kind === 'habit' ? habits.find((habit) => habit.id === scope.id) : undefined;
  const habitEntryLog = selectedHabit ? {
    habit: selectedHabit,
    entries: (await loadHabitEntryLog(supabase, selectedHabit.id)).data ?? [],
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

export default withServerTimingPage('page:/stats', StatsPage);

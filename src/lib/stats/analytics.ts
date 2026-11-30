import type { Category, DayTask, Habit, HabitCompletion, Task } from '@/types/database';
import { calculateListTaskStats, type ListTaskStats } from './list-tasks';
import { clockTimeToMinutes } from '@/lib/habits/time';
import {
  calculateDailyStats,
  calculateDayTaskStats,
  calculateHabitStats,
  calculateStreak,
  calculateWeekdayStats,
  comparePeriods,
  getHabitsNeedingAttention,
  getTopHabits,
  previousPeriodRange,
  type DailyStats,
  type HabitStats,
} from './calculations';

export type StatisticsRangePreset = '7' | '30' | '90' | 'custom';
export type StatisticsScope =
  | { kind: 'all' }
  | { kind: 'habit'; id: string }
  | { kind: 'category'; id: string };

export interface StatisticsRange {
  preset: StatisticsRangePreset;
  startDateKey: string;
  endDateKey: string;
}

export interface StatisticsHabit extends Habit {
  category: Pick<Category, 'id' | 'name' | 'color'> | null;
}

export interface HabitTargetComparison {
  kind: 'quantity' | 'clock';
  target: number;
  average: number | null;
  successRate: number | null;
  unit: string;
}

export interface AnalyticsHabitRow extends HabitStats {
  category: StatisticsHabit['category'];
  type: Habit['type'];
  scheduleType: Habit['schedule_type'];
  targetComparison: HabitTargetComparison | null;
}

export interface AnalyticsCategoryRow {
  id: string | null;
  name: string;
  color: string | null;
  scheduled: number;
  completed: number;
  completionRate: number | null;
  habits: number;
}

export interface StatisticsAnalyticsModel {
  range: StatisticsRange;
  previousRange: { startDateKey: string; endDateKey: string };
  scope: StatisticsScope;
  daily: DailyStats[];
  rollingAverage: (number | null)[];
  previousDaily: DailyStats[];
  weekday: ReturnType<typeof calculateWeekdayStats>;
  habits: AnalyticsHabitRow[];
  topHabits: HabitStats[];
  habitsNeedingAttention: HabitStats[];
  categories: AnalyticsCategoryRow[];
  dayTasks: ReturnType<typeof calculateDayTaskStats>;
  /** Null when the tasks read failed: shown as unavailable rather than 0. */
  listTasks: ListTaskStats | null;
  totalScheduled: number;
  totalCompleted: number;
  completionRate: number | null;
  comparison: ReturnType<typeof comparePeriods>;
  numericTrackers: NumericTrackerSummary[];
}

export interface NumericTrackerSummary {
  habitId: string;
  habitName: string;
  unit: string | null;
  latest: number;
  average: number;
  minimum: number;
  maximum: number;
  points: { date: string; value: number }[];
}

export function buildStatisticsAnalyticsModel({
  habits,
  completions,
  dayTasks,
  range,
  scope,
  timeZone,
  breakDays,
  listTasks,
}: {
  habits: readonly StatisticsHabit[];
  /** Through the range end. Rows before the previous period's start only feed the current streak. */
  completions: readonly HabitCompletion[];
  dayTasks: readonly DayTask[];
  range: StatisticsRange;
  scope: StatisticsScope;
  timeZone: string;
  /** Break day keys: never scheduled, and streaks skip them. */
  breakDays?: ReadonlySet<string>;
  /** Completed list tasks (bounded to the comparison window) and linked day-task completions; null when the read failed. */
  listTasks?: { tasks: Pick<Task, 'id' | 'completed_at'>[]; linked: { taskId: string; completedOn: string | null }[] } | null;
}): StatisticsAnalyticsModel {
  const previousRange = previousPeriodRange(range.startDateKey, range.endDateKey);
  const scopedHabits = filterHabitsForScope(habits, scope);
  const scopedHabitIds = new Set(scopedHabits.map((habit) => habit.id));
  const scopedCompletions = completions.filter((completion) => scopedHabitIds.has(completion.habit_id));
  const periodCompletions = scopedCompletions.filter((completion) => completion.completed_date >= previousRange.startDateKey);
  const currentCompletions = scopedCompletions.filter(
    (completion) => completion.completed_date >= range.startDateKey && completion.completed_date <= range.endDateKey
  );
  const daily = calculateDailyStats(
    scopedHabits,
    currentCompletions,
    range.startDateKey,
    range.endDateKey,
    timeZone,
    [],
    breakDays
  );
  const previousDaily = calculateDailyStats(
    scopedHabits,
    periodCompletions,
    previousRange.startDateKey,
    previousRange.endDateKey,
    timeZone,
    [],
    breakDays
  );
  const totalScheduled = daily.reduce((sum, day) => sum + day.scheduled, 0);
  const totalCompleted = daily.reduce((sum, day) => sum + day.completed, 0);
  const completionRate = totalScheduled === 0 ? null : Math.round((totalCompleted / totalScheduled) * 100);

  const habitRows = scopedHabits
    .map((habit) => toHabitRow(habit, currentCompletions, scopedCompletions, range, timeZone, breakDays))
    .filter((habit) => habit.totalScheduled > 0 || (habit.loggedDays ?? 0) > 0)
    .sort((a, b) => b.completionRate - a.completionRate || a.habitName.localeCompare(b.habitName));
  const lookbackDays = previousDaily.slice(-6);
  const trendDays = [...lookbackDays, ...daily];

  return {
    range,
    previousRange,
    scope,
    daily,
    rollingAverage: daily.map((_, index) => {
      const end = lookbackDays.length + index;
      const days = trendDays.slice(Math.max(0, end - 6), end + 1);
      const scheduled = days.reduce((sum, day) => sum + day.scheduled, 0);
      return scheduled ? Math.round(days.reduce((sum, day) => sum + day.completed, 0) / scheduled * 100) : null;
    }),
    previousDaily,
    weekday: calculateWeekdayStats(daily),
    habits: habitRows,
    topHabits: getTopHabits(scopedHabits, currentCompletions, range.startDateKey, range.endDateKey, timeZone, 3, breakDays),
    habitsNeedingAttention: getHabitsNeedingAttention(scopedHabits, currentCompletions, range.startDateKey, range.endDateKey, timeZone, 3, breakDays).filter((habit) => habit.completionRate < 100),
    categories: aggregateCategories(habitRows),
    dayTasks: calculateDayTaskStats(dayTasks as DayTask[], range.startDateKey, range.endDateKey, timeZone),
    listTasks: listTasks === null ? null : calculateListTaskStats({ tasks: listTasks?.tasks ?? [], linked: listTasks?.linked ?? [], range, previous: previousRange, timeZone }),
    totalScheduled,
    totalCompleted,
    completionRate,
    comparison: comparePeriods(daily, previousDaily),
    numericTrackers: buildNumericTrackerSummaries(scopedHabits, currentCompletions),
  };
}

function buildNumericTrackerSummaries(habits: readonly StatisticsHabit[], completions: readonly HabitCompletion[]): NumericTrackerSummary[] {
  return habits.flatMap((habit) => {
    if (habit.type !== 'tracker' || habit.tracker_mode !== 'number') return [];
    const points = completions
      .filter((completion) => completion.habit_id === habit.id && completion.value !== null && Number.isFinite(completion.value))
      .map((completion) => ({ date: completion.completed_date, value: completion.value as number }))
      .sort((a, b) => a.date.localeCompare(b.date));
    if (points.length === 0) return [];
    const values = points.map((point) => point.value);
    return [{
      habitId: habit.id,
      habitName: habit.name,
      unit: habit.target_unit,
      latest: points[points.length - 1].value,
      average: roundTwoDecimals(values.reduce((sum, value) => sum + value, 0) / values.length),
      minimum: Math.min(...values),
      maximum: Math.max(...values),
      points,
    }];
  });
}

export function filterHabitsForScope(
  habits: readonly StatisticsHabit[],
  scope: StatisticsScope
): StatisticsHabit[] {
  if (scope.kind === 'habit') return habits.filter((habit) => habit.id === scope.id);
  if (scope.kind === 'category') return habits.filter((habit) => habit.category_id === scope.id);
  return [...habits];
}

function toHabitRow(
  habit: StatisticsHabit,
  completions: readonly HabitCompletion[],
  history: readonly HabitCompletion[],
  range: StatisticsRange,
  timeZone: string,
  breakDays?: ReadonlySet<string>
): AnalyticsHabitRow {
  const stats = calculateHabitStats(habit, completions as HabitCompletion[], range.startDateKey, range.endDateKey, timeZone, breakDays);
  // The current streak reaches back before the range so it matches the Home and Habits streak chips.
  const currentStreak = calculateStreak(habit, history.filter((completion) => completion.habit_id === habit.id), range.endDateKey, timeZone, breakDays).current;
  return {
    ...stats,
    currentStreak,
    longestStreak: Math.max(stats.longestStreak, currentStreak),
    category: habit.category,
    type: habit.type,
    scheduleType: habit.schedule_type,
    targetComparison: getTargetComparison(habit, completions),
  };
}

function getTargetComparison(habit: StatisticsHabit, completions: readonly HabitCompletion[]): HabitTargetComparison | null {
  const habitCompletions = completions.filter((completion) => completion.habit_id === habit.id);
  if ((habit.type === 'count' || habit.type === 'timed') && habit.target_value !== null) {
    const values = habitCompletions
      .map((completion) => completion.value)
      .filter((value): value is number => value !== null);
    return {
      kind: 'quantity',
      target: habit.target_value,
      average: values.length === 0 ? null : roundOneDecimal(values.reduce((sum, value) => sum + value, 0) / values.length),
      successRate: values.length === 0 ? null : Math.round((values.filter((value) => value >= habit.target_value!).length / values.length) * 100),
      unit: habit.target_unit ?? (habit.type === 'timed' ? 'seconds' : 'units'),
    };
  }
  if (habit.type === 'time') {
    const target = clockTimeToMinutes(habit.target_time);
    const values = habitCompletions
      .map((completion) => clockTimeToMinutes(completion.completed_time))
      .filter((value): value is number => value !== null);
    if (target === null) return null;
    return {
      kind: 'clock',
      target,
      average: values.length === 0 ? null : roundOneDecimal(values.reduce((sum, value) => sum + value, 0) / values.length),
      successRate: values.length === 0 ? null : Math.round((values.filter((value) => value <= target).length / values.length) * 100),
      unit: 'minutes after midnight',
    };
  }
  return null;
}

function aggregateCategories(rows: readonly AnalyticsHabitRow[]): AnalyticsCategoryRow[] {
  const categories = new Map<string, AnalyticsCategoryRow>();
  for (const habit of rows) {
    const id = habit.category?.id ?? null;
    const key = id ?? 'uncategorized';
    const row = categories.get(key) ?? {
      id,
      name: habit.category?.name ?? 'Uncategorized',
      color: habit.category?.color ?? null,
      scheduled: 0,
      completed: 0,
      completionRate: null,
      habits: 0,
    };
    row.scheduled += habit.totalScheduled;
    row.completed += habit.totalCompleted;
    row.habits += 1;
    row.completionRate = row.scheduled === 0 ? null : Math.round((row.completed / row.scheduled) * 100);
    categories.set(key, row);
  }
  return [...categories.values()].sort((a, b) => b.completed - a.completed || a.name.localeCompare(b.name));
}

function roundOneDecimal(value: number): number {
  return Math.round(value * 10) / 10;
}

function roundTwoDecimals(value: number): number {
  return Math.round(value * 100) / 100;
}

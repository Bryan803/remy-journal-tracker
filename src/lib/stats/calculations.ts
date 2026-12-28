import type { DayTask, Habit, HabitCompletion } from '@/types/database';
import { clockTimeToMinutes } from '@/lib/habits/time';
import { calculateDailyProgressFromIndex, createDailyProgressIndex, getDayTaskCompletionDate } from '@/lib/daily-progress';
import { isHabitCompletionComplete } from '@/lib/habits/status';
import { addCalendarDays, assertDateKey, dateKeyFromDate, dateKeyFromTimestamp } from '@/lib/calendar-date';
import { getHabitDayScore, getWeeklyQuotaProgress, startOfMondayWeek } from '@/lib/habits/schedule-rules';

export interface HabitStats {
  habitId: string;
  habitName: string;
  totalScheduled: number;
  totalCompleted: number;
  completionRate: number;
  currentStreak: number;
  longestStreak: number;
  averageValue?: number;
  loggedDays?: number;
  positiveResponses?: number;
  negativeResponses?: number;
  positiveResponseRate?: number | null;
  latestValue?: number;
  minimumValue?: number;
  maximumValue?: number;
}

export interface DailyStats {
  date: string;
  scheduled: number;
  completed: number;
  completionRate: number;
  habitsScheduled: number;
  habitsCompleted: number;
  dayTasksScheduled: number;
  dayTasksCompleted: number;
  carryoverTasks: number;
  /** Break day: only done habits contribute to the score. */
  isBreak?: boolean;
}

export interface WeeklyStats {
  weekStart: string;
  weekEnd: string;
  totalScheduled: number;
  totalCompleted: number;
  completionRate: number;
  dailyBreakdown: DailyStats[];
}

export interface OverallStats {
  totalHabits: number;
  activeHabits: number;
  totalCompletions: number;
  overallCompletionRate: number;
  bestDay: { date: string; rate: number } | null;
  worstDay: { date: string; rate: number } | null;
  currentOverallStreak: number;
}

export interface CompletionTimeInsight {
  habitId: string;
  habitName: string;
  samples: number;
  medianMinutes: number;
  earliestMinutes: number;
  latestMinutes: number;
  lastCompletedDate: string;
  lastCompletedMinutes: number;
  targetMinutes?: number;
  medianDeltaMinutes?: number;
  onTimeRate?: number;
  completionTimeLabel: 'recorded time' | 'check-off time';
}

export interface PeriodComparison {
  currentRate: number;
  previousRate: number | null;
  percentagePointDelta: number | null;
}

export interface WeekdayStats {
  weekday: number;
  scheduled: number;
  completed: number;
  completionRate: number | null;
}

export interface DayTaskStats {
  assigned: number;
  completed: number;
  sameDayCompleted: number;
  carriedOver: number;
  completedLate: number;
  averageDaysLate: number | null;
  openCarryover: number;
  oldestOpenCarryoverDays: number | null;
}

interface CompletionTimeSample {
  completedDate: string;
  minutes: number;
}

export function calculateCompletionRate(
  completed: number,
  total: number
): number {
  if (total === 0) return 0;
  return Math.round((completed / total) * 100);
}

/** Days from `from` up to but not including `to` (0 when `to` is not later). */
function daysBefore(from: string, to: string): number {
  let days = 0;
  for (let date = from; date < to; date = addCalendarDays(date, 1)) days += 1;
  return days;
}

function totals(days: readonly DailyStats[]) {
  return { scheduled: days.reduce((sum, day) => sum + day.scheduled, 0), completed: days.reduce((sum, day) => sum + day.completed, 0) };
}

/** Returns the immediately preceding range with the same inclusive day count. */
export function previousPeriodRange(startDateKey: string, endDateKey: string): { startDateKey: string; endDateKey: string } {
  assertDateKey(startDateKey); assertDateKey(endDateKey);
  const days = daysBefore(startDateKey, addCalendarDays(endDateKey, 1));
  return { startDateKey: addCalendarDays(startDateKey, -days), endDateKey: addCalendarDays(startDateKey, -1) };
}

export function comparePeriods(current: readonly DailyStats[], previous: readonly DailyStats[]): PeriodComparison {
  const rate = (days: readonly DailyStats[]) => {
    const { scheduled, completed } = totals(days);
    return scheduled === 0 ? null : calculateCompletionRate(completed, scheduled);
  };
  const currentRate = rate(current) ?? 0;
  const previousRate = rate(previous);
  return { currentRate, previousRate, percentagePointDelta: previousRate === null ? null : currentRate - previousRate };
}

export function calculateWeekdayStats(dailyStats: readonly DailyStats[]): WeekdayStats[] {
  return Array.from({ length: 7 }, (_, weekday) => {
    const { scheduled, completed } = totals(dailyStats.filter((day) => new Date(`${day.date}T00:00:00.000Z`).getUTCDay() === weekday));
    return { weekday, scheduled, completed, completionRate: scheduled === 0 ? null : calculateCompletionRate(completed, scheduled) };
  });
}

export function calculateDayTaskStats(tasks: readonly DayTask[], startDateKey: string, endDateKey: string, timeZone: string): DayTaskStats {
  assertDateKey(startDateKey); assertDateKey(endDateKey);
  const assigned = tasks.filter((task) => task.task_date >= startDateKey && task.task_date <= endDateKey);
  const completed = assigned.filter((task) => getDayTaskCompletionDate(task, timeZone));
  const lateDays = completed.map((task) => daysBefore(task.task_date, getDayTaskCompletionDate(task, timeZone)!));
  const open = tasks.filter((task) => task.task_date < endDateKey && !getDayTaskCompletionDate(task, timeZone));
  const openAges = open.map((task) => daysBefore(task.task_date, endDateKey));
  const late = lateDays.filter((days) => days > 0);
  return {
    assigned: assigned.length,
    completed: completed.length,
    sameDayCompleted: lateDays.filter((days) => days === 0).length,
    carriedOver: assigned.filter((task) => { const completedOn = getDayTaskCompletionDate(task, timeZone); return !completedOn || completedOn > task.task_date; }).length,
    completedLate: late.length,
    averageDaysLate: late.length ? Math.round((late.reduce((sum, days) => sum + days, 0) / late.length) * 10) / 10 : null,
    openCarryover: open.length,
    oldestOpenCarryoverDays: openAges.length ? Math.max(...openAges) : null,
  };
}

/** Median on a 24-hour clock, rotating around its largest empty gap first. */
export function circularMedianMinutes(samples: readonly number[]): number | null {
  if (samples.length === 0) return null;
  const sorted = [...samples].sort((a, b) => a - b);
  if (sorted.length === 1) return sorted[0];
  let largestGap = -1;
  let splitAfter = 0;
  for (let index = 0; index < sorted.length; index += 1) {
    const next = index === sorted.length - 1 ? sorted[0] + 1440 : sorted[index + 1];
    if (next - sorted[index] > largestGap) { largestGap = next - sorted[index]; splitAfter = index; }
  }
  const rotated = [...sorted.slice(splitAfter + 1), ...sorted.slice(0, splitAfter + 1).map((value) => value + 1440)];
  const middle = Math.floor(rotated.length / 2);
  const median = rotated.length % 2 === 1 ? rotated[middle] : Math.round((rotated[middle - 1] + rotated[middle]) / 2);
  return median % 1440;
}

/** Done on its own day: complete by the product done rule and not recorded late through carry-over. Streaks use
 * this; completion rates and other stats still count late entries as completed (isHabitCompletionComplete). */
export function isOnTimeDone(habit: Habit, completion?: HabitCompletion | null): boolean {
  return isHabitCompletionComplete(habit, completion) && completion?.completed_late !== true;
}

export interface OnTimeStreak {
  count: number;
  unit: 'day' | 'week';
  /** The run reached windowStartKey with older history unread: show it as `count+`. */
  capped: boolean;
}

/**
 * The current streak as of asOfDateKey, counted in on-time done scheduled days (or met weeks for times_per_week).
 * Undone break/off-days are skipped; done ones extend it. All-break weeks are skipped unless their plain quota
 * is met. When asOfDateKey is today (todayKey, default the
 * current date in timeZone), today still undone (or this week not yet met) does not break it: the count runs up to
 * the last on-time done one. For a past as-of date, a miss on that day (or an unmet week) breaks it as usual.
 * Only completions dated on or after windowStartKey are read; times_per_week reads whole Monday weeks from the first
 * one starting on/after it.
 */
export function currentOnTimeStreak(
  habit: Habit,
  completions: readonly HabitCompletion[],
  asOfDateKey: string,
  timeZone: string,
  breakSet: ReadonlySet<string> | undefined,
  windowStartKey: string,
  todayKey: string = dateKeyFromDate(new Date(), timeZone),
): OnTimeStreak {
  assertDateKey(asOfDateKey);
  assertDateKey(windowStartKey);
  assertDateKey(todayKey);
  const asOfIsToday = asOfDateKey === todayKey;
  const createdDate = habit.created_at ? dateKeyFromTimestamp(habit.created_at, timeZone) : asOfDateKey;
  const onTime = completions.filter((completion) => completion.habit_id === habit.id && isOnTimeDone(habit, completion));
  let count = 0;
  let broken = false;
  if (habit.schedule_type === 'times_per_week') {
    const windowWeek = startOfMondayWeek(windowStartKey) === windowStartKey ? windowStartKey : addCalendarDays(startOfMondayWeek(windowStartKey), 7);
    const createdWeek = startOfMondayWeek(createdDate);
    const firstWeek = windowWeek > createdWeek ? windowWeek : createdWeek;
    // Judge the as-of week by what was done up to that day, not later in the same week.
    const onTimeByAsOf = onTime.filter((completion) => completion.completed_date <= asOfDateKey);
    for (let week = startOfMondayWeek(asOfDateKey); week >= firstWeek; week = addCalendarDays(week, -7)) {
      const progress = getWeeklyQuotaProgress(habit, onTimeByAsOf, week, timeZone, breakSet)!;
      if (progress.isBreakWeek) continue;
      if (progress.isMet) { count += 1; continue; }
      // This week, still open and not met yet, neither counts nor breaks.
      if (asOfIsToday && progress.weekEnd > asOfDateKey) continue;
      broken = true;
      break;
    }
    return { count, unit: 'week', capped: !broken && count > 0 && windowWeek > createdWeek };
  }
  const byDate = new Map(completions.filter((completion) => completion.habit_id === habit.id).map((completion) => [completion.completed_date, completion]));
  const from = windowStartKey > createdDate ? windowStartKey : createdDate;
  for (let date = asOfDateKey; date >= from; date = addCalendarDays(date, -1)) {
    const score = getHabitDayScore(habit, byDate.get(date), date, timeZone, breakSet);
    if (!score.scheduled || score.isStreakNeutral) continue;
    if (score.onTime) { count += 1; continue; }
    if (asOfIsToday && date === asOfDateKey) continue;
    broken = true;
    break;
  }
  return { count, unit: 'day', capped: !broken && count > 0 && createdDate < windowStartKey };
}

/** Current (currentOnTimeStreak over 365 days, or every week since creation) and longest on-time streaks.
 * todayKey defaults to the current date in timeZone (see currentOnTimeStreak). */
export function calculateStreak(
  habit: Habit,
  completions: HabitCompletion[],
  endDateKey: string,
  timeZone: string,
  breakDays?: ReadonlySet<string>,
  todayKey: string = dateKeyFromDate(new Date(), timeZone),
): { current: number; longest: number } {
  assertDateKey(endDateKey);
  const createdDate = habit.created_at ? dateKeyFromTimestamp(habit.created_at, timeZone) : endDateKey;
  const onTime = completions.filter((completion) => completion.habit_id === habit.id && completion.completed_date <= endDateKey && isOnTimeDone(habit, completion));
  if (habit.schedule_type === 'times_per_week') {
    const firstWeek = startOfMondayWeek(createdDate);
    const lastWeek = startOfMondayWeek(endDateKey);
    const current = currentOnTimeStreak(habit, completions, endDateKey, timeZone, breakDays, firstWeek, todayKey).count;
    let longest = 0; let run = 0;
    for (let week = firstWeek; week <= lastWeek; week = addCalendarDays(week, 7)) {
      const progress = getWeeklyQuotaProgress(habit, onTime, week, timeZone, breakDays);
      // All-break weeks are skipped: they neither extend nor break the streak.
      if (progress?.isBreakWeek) continue;
      if (progress?.isMet) { run += 1; longest = Math.max(longest, run); } else if (addCalendarDays(week, 6) <= endDateKey) run = 0;
    }
    return { current, longest: Math.max(longest, current) };
  }
  const current = currentOnTimeStreak(habit, completions, endDateKey, timeZone, breakDays, addCalendarDays(endDateKey, -365), todayKey).count;
  const onTimeDates = onTime.map((completion) => completion.completed_date).sort();
  const byDate = new Map(completions.filter((completion) => completion.habit_id === habit.id).map((completion) => [completion.completed_date, completion]));
  let longestStreak = 0;
  let tempStreak = 0;
  if (onTimeDates.length > 0) {
    const lastDate = onTimeDates[onTimeDates.length - 1];
    for (let checkDate = onTimeDates[0]; checkDate <= lastDate; checkDate = addCalendarDays(checkDate, 1)) {
      const score = getHabitDayScore(habit, byDate.get(checkDate), checkDate, timeZone, breakDays);
      if (!score.scheduled || score.isStreakNeutral) continue;
      if (score.onTime) {
        tempStreak++;
        longestStreak = Math.max(longestStreak, tempStreak);
      } else {
        tempStreak = 0;
      }
    }
  }

  return { current, longest: Math.max(longestStreak, current) };
}

/** What weekly quotas are judged on when a range cuts a week: rows of the whole weeks, through endDateKey. */
export interface WeeklyWindow {
  completions: HabitCompletion[];
  /** The range's last Sunday, or today when that week is still running. */
  endDateKey: string;
  /** An unmet week that ends after this day may still be met, so it is not counted as missed. */
  closedThrough: string;
}

export function calculateHabitStats(
  habit: Habit,
  completions: HabitCompletion[],
  startDateKey: string,
  endDateKey: string,
  timeZone: string,
  breakDays?: ReadonlySet<string>,
  weekly: WeeklyWindow = { completions, endDateKey, closedThrough: endDateKey }
): HabitStats {
  const habitCompletions = completions.filter((c) => c.habit_id === habit.id);
  const byDate = new Map(habitCompletions.map((completion) => [completion.completed_date, completion]));

  let totalScheduled = 0;
  let totalCompleted = 0;
  const values: number[] = [];

  if (habit.schedule_type === 'times_per_week') {
    const createdDate = dateKeyFromTimestamp(habit.created_at, timeZone);
    const firstWeek = startOfMondayWeek(startDateKey > createdDate ? startDateKey : createdDate);
    const lastWeek = startOfMondayWeek(endDateKey);
    for (let week = firstWeek; week <= lastWeek; week = addCalendarDays(week, 7)) {
      const progress = getWeeklyQuotaProgress(habit, weekly.completions, week, timeZone, breakDays)!;
      if (progress.isBreakWeek) continue;
      const closed = progress.weekEnd <= weekly.closedThrough;
      if (closed || progress.isMet) {
        totalScheduled += 1;
        if (progress.isMet) totalCompleted += 1;
      }
    }
  } else {
    for (let day = startDateKey; day <= endDateKey; day = addCalendarDays(day, 1)) {
      const score = getHabitDayScore(habit, byDate.get(day), day, timeZone, breakDays);
      if (score.scheduled) {
        totalScheduled++;
        if (score.completed) totalCompleted++;
      }
    }
  }

  habitCompletions
    .filter((c) => isHabitCompletionComplete(habit, c) && c.value !== null)
    .forEach((c) => values.push(c.value!));

  const streaks = habit.schedule_type === 'times_per_week'
    ? calculateStreak(habit, weekly.completions, weekly.endDateKey, timeZone, breakDays)
    : calculateStreak(habit, habitCompletions, endDateKey, timeZone, breakDays);
  const trackerCompletions = habit.type === 'tracker' && habit.tracker_mode !== 'number'
    ? habitCompletions.filter((completion) => completion.tracker_response !== null && completion.tracker_response !== undefined)
    : [];
  const positiveResponses = trackerCompletions.filter((completion) => completion.tracker_response === true).length;
  const negativeResponses = trackerCompletions.filter((completion) => completion.tracker_response === false).length;
  const numericTrackerCompletions = habit.type === 'tracker' && habit.tracker_mode === 'number'
    ? habitCompletions.filter((completion) => completion.value !== null && Number.isFinite(completion.value))
    : [];
  const numericValues = numericTrackerCompletions.map((completion) => completion.value as number);
  const latestNumeric = [...numericTrackerCompletions].sort((a, b) => b.completed_date.localeCompare(a.completed_date))[0]?.value ?? undefined;

  return {
    habitId: habit.id,
    habitName: habit.name,
    totalScheduled,
    totalCompleted,
    completionRate: calculateCompletionRate(totalCompleted, totalScheduled),
    currentStreak: streaks.current,
    longestStreak: streaks.longest,
    averageValue: values.length > 0 ? Math.round((values.reduce((a, b) => a + b, 0) / values.length) * 10) / 10 : undefined,
    ...(habit.type === 'tracker' && habit.tracker_mode !== 'number' ? {
      loggedDays: trackerCompletions.length,
      positiveResponses,
      negativeResponses,
      positiveResponseRate: trackerCompletions.length ? Math.round((positiveResponses / trackerCompletions.length) * 100) : null,
    } : habit.type === 'tracker' ? {
      loggedDays: numericTrackerCompletions.length,
      averageValue: numericValues.length ? Math.round((numericValues.reduce((sum, value) => sum + value, 0) / numericValues.length) * 100) / 100 : undefined,
      latestValue: latestNumeric,
      minimumValue: numericValues.length ? Math.min(...numericValues) : undefined,
      maximumValue: numericValues.length ? Math.max(...numericValues) : undefined,
    } : {}),
  };
}

export function calculateDailyStats(
  habits: Habit[],
  completions: HabitCompletion[],
  startDateKey: string,
  endDateKey: string,
  timeZone: string,
  dayTasks: DayTask[] = [],
  breakDays?: ReadonlySet<string>
): DailyStats[] {
  assertDateKey(startDateKey); assertDateKey(endDateKey);
  const index = createDailyProgressIndex({ habits, completions, dayTasks, timeZone, breakDays });
  const activeCarryover = new Map<string, DayTask>();
  const removalsByDate = new Map<string, string[]>();
  for (const task of index.tasksByAssignedDate) {
    const completionDate = getDayTaskCompletionDate(task, timeZone);
    if (task.task_date < startDateKey && (!completionDate || completionDate > startDateKey)) activeCarryover.set(task.id, task);
    if (completionDate && completionDate >= startDateKey && completionDate <= endDateKey) {
      const removals = removalsByDate.get(completionDate) ?? [];
      removals.push(task.id); removalsByDate.set(completionDate, removals);
    }
  }
  const daily: DailyStats[] = [];
  for (let dateKey = startDateKey; dateKey <= endDateKey; dateKey = addCalendarDays(dateKey, 1)) {
    for (const taskId of removalsByDate.get(dateKey) ?? []) activeCarryover.delete(taskId);
    const progress = calculateDailyProgressFromIndex({ dateKey, index, carryoverTasks: activeCarryover.size });

    daily.push({
      date: progress.date,
      scheduled: progress.scheduled,
      completed: progress.completed,
      completionRate: progress.completionRate,
      habitsScheduled: progress.habitsScheduled,
      habitsCompleted: progress.habitsCompleted,
      dayTasksScheduled: progress.dayTasksScheduled,
      dayTasksCompleted: progress.dayTasksCompleted,
      carryoverTasks: progress.carryoverTasks,
      isBreak: progress.isBreak,
    });
    for (const task of index.assignedTasksByDate.get(dateKey) ?? []) {
      const completionDate = getDayTaskCompletionDate(task, timeZone);
      if (!completionDate || completionDate > dateKey) activeCarryover.set(task.id, task);
    }
  }
  return daily;
}

export function calculateWeeklyStats(
  habits: Habit[],
  completions: HabitCompletion[],
  weekDateKey: string,
  timeZone: string,
  dayTasks: DayTask[] = [],
  breakDays?: ReadonlySet<string>
): WeeklyStats {
  const weekStartKey = startOfMondayWeek(weekDateKey);
  const weekEndKey = addCalendarDays(weekStartKey, 6);
  const dailyBreakdown = calculateDailyStats(habits, completions, weekStartKey, weekEndKey, timeZone, dayTasks, breakDays);
  const { scheduled: totalScheduled, completed: totalCompleted } = totals(dailyBreakdown);
  return {
    weekStart: weekStartKey,
    weekEnd: weekEndKey,
    totalScheduled,
    totalCompleted,
    completionRate: calculateCompletionRate(totalCompleted, totalScheduled),
    dailyBreakdown,
  };
}

export function calculateOverallStats(
  habits: Habit[],
  completions: HabitCompletion[],
  startDateKey: string,
  endDateKey: string,
  timeZone: string,
  dayTasks: DayTask[] = [],
  breakDays?: ReadonlySet<string>
): OverallStats {
  const activeHabits = habits.filter((h) => h.is_active);
  const dailyStats = calculateDailyStats(habits, completions, startDateKey, endDateKey, timeZone, dayTasks, breakDays);
  const { scheduled: totalScheduled, completed: totalCompleted } = totals(dailyStats);

  const daysWithHabits = dailyStats.filter((d) => d.scheduled > 0);

  let bestDay: { date: string; rate: number } | null = null;
  let worstDay: { date: string; rate: number } | null = null;

  if (daysWithHabits.length > 0) {
    const sorted = [...daysWithHabits].sort(
      (a, b) => b.completionRate - a.completionRate
    );
    bestDay = { date: sorted[0].date, rate: sorted[0].completionRate };
    worstDay = {
      date: sorted[sorted.length - 1].date,
      rate: sorted[sorted.length - 1].completionRate,
    };
  }

  let currentOverallStreak = 0;
  for (const day of [...dailyStats].reverse()) {
    if (day.scheduled === 0) continue;
    if (day.completionRate !== 100) break;
    currentOverallStreak++;
  }

  return {
    totalHabits: habits.length,
    activeHabits: activeHabits.length,
    totalCompletions: totalCompleted,
    overallCompletionRate: calculateCompletionRate(totalCompleted, totalScheduled),
    bestDay,
    worstDay,
    currentOverallStreak,
  };
}

export function getTopHabits(
  habits: Habit[],
  completions: HabitCompletion[],
  startDateKey: string,
  endDateKey: string,
  timeZone: string,
  limit: number = 5,
  breakDays?: ReadonlySet<string>,
  weekly?: WeeklyWindow
): HabitStats[] {
  return rankedHabitStats(habits, completions, startDateKey, endDateKey, timeZone, breakDays, -1, weekly).slice(0, limit);
}

/** Scheduled habits' stats ordered by completion rate (1 ascending, -1 descending). */
function rankedHabitStats(habits: Habit[], completions: HabitCompletion[], startDateKey: string, endDateKey: string, timeZone: string, breakDays: ReadonlySet<string> | undefined, order: 1 | -1, weekly?: WeeklyWindow) {
  return habits.map((habit) => calculateHabitStats(habit, completions, startDateKey, endDateKey, timeZone, breakDays, weekly))
    .filter((stats) => stats.totalScheduled > 0)
    .sort((a, b) => order * (a.completionRate - b.completionRate));
}

export function getHabitsNeedingAttention(
  habits: Habit[],
  completions: HabitCompletion[],
  startDateKey: string,
  endDateKey: string,
  timeZone: string,
  limit: number = 5,
  breakDays?: ReadonlySet<string>,
  weekly?: WeeklyWindow
): HabitStats[] {
  return rankedHabitStats(habits, completions, startDateKey, endDateKey, timeZone, breakDays, 1, weekly).slice(0, limit);
}

export function getCompletionTimeInsights(
  habits: Habit[],
  completions: HabitCompletion[],
  limit: number = 5,
  timeZone: string = 'UTC'
): CompletionTimeInsight[] {
  const habitMap = new Map(habits.map((habit) => [habit.id, habit]));
  const byHabit = new Map<string, CompletionTimeSample[]>();

  const addSample = (completion: HabitCompletion, minutes: number) => {
    byHabit.set(completion.habit_id, [...(byHabit.get(completion.habit_id) ?? []), { completedDate: completion.completed_date, minutes }]);
  };

  completions.filter((completion) => {
    const habit = habitMap.get(completion.habit_id);
    return habit !== undefined && isHabitCompletionComplete(habit, completion);
  }).forEach((completion) => {
    const recordedTime = completion.completed_time?.match(/^(\d{2}):(\d{2})/);
    if (recordedTime) {
      const hour = Number(recordedTime[1]);
      const minute = Number(recordedTime[2]);
      if (hour >= 0 && hour < 24 && minute >= 0 && minute < 60) addSample(completion, hour * 60 + minute);
      return;
    }
    const timestamp = completion.completed_at ?? completion.submitted_at ?? completion.created_at;
    if (!timestamp) return;
    const date = new Date(timestamp);
    if (Number.isNaN(date.getTime())) return;
    const parts = new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(date);
    const hour = Number(parts.find((part) => part.type === 'hour')?.value);
    const minute = Number(parts.find((part) => part.type === 'minute')?.value);
    if (Number.isInteger(hour) && Number.isInteger(minute)) addSample(completion, hour * 60 + minute);
  });

  return [...byHabit.entries()]
    .map(([habitId, samples]) => {
      const sorted = samples.map((sample) => sample.minutes).sort((a, b) => a - b);
      const lastCompleted = [...samples].sort((a, b) => b.completedDate.localeCompare(a.completedDate))[0];
      const medianMinutes = circularMedianMinutes(sorted)!;
      const targetMinutes = clockTimeToMinutes(habitMap.get(habitId)?.target_time);
      const onTimeSamples = targetMinutes === null ? [] : samples.filter((sample) => sample.minutes <= targetMinutes);

      return {
        habitId,
        habitName: habitMap.get(habitId)!.name,
        samples: samples.length,
        medianMinutes,
        earliestMinutes: sorted[0],
        latestMinutes: sorted[sorted.length - 1],
        lastCompletedDate: lastCompleted.completedDate,
        lastCompletedMinutes: lastCompleted.minutes,
        completionTimeLabel: habitMap.get(habitId)?.type === 'time' ? 'recorded time' as const : 'check-off time' as const,
        ...(targetMinutes === null
          ? {}
          : {
              targetMinutes,
              medianDeltaMinutes: medianMinutes - targetMinutes,
              onTimeRate: Math.round((onTimeSamples.length / samples.length) * 100),
            }),
      };
    })
    .sort((a, b) => b.samples - a.samples || a.habitName.localeCompare(b.habitName))
    .slice(0, limit);
}

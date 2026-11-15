import type { DayTask, Habit, HabitCompletion } from '@/types/database';
import { isHabitDueOnDate } from '@/lib/habits/scheduling';
import { clockTimeToMinutes } from '@/lib/habits/time';
import { calculateDailyProgressFromIndex, createDailyProgressIndex, getDayTaskCompletionDate } from '@/lib/daily-progress';
import { isHabitCompletionComplete } from '@/lib/habits/status';
import { addCalendarDays, assertDateKey, dateKeyFromTimestamp } from '@/lib/calendar-date';
import { getWeeklyQuotaProgress, startOfMondayWeek } from '@/lib/habits/schedule-rules';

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
  /** Break day: not scheduled (scheduled 0) and not scored. */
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

/** Returns the immediately preceding range with the same inclusive day count. */
export function previousPeriodRange(startDateKey: string, endDateKey: string): { startDateKey: string; endDateKey: string } {
  assertDateKey(startDateKey); assertDateKey(endDateKey);
  let days = 0;
  for (let day = startDateKey; day <= endDateKey; day = addCalendarDays(day, 1)) days += 1;
  return { startDateKey: addCalendarDays(startDateKey, -days), endDateKey: addCalendarDays(startDateKey, -1) };
}

export function comparePeriods(current: readonly DailyStats[], previous: readonly DailyStats[]): PeriodComparison {
  const rate = (days: readonly DailyStats[]) => {
    const scheduled = days.reduce((sum, day) => sum + day.scheduled, 0);
    const completed = days.reduce((sum, day) => sum + day.completed, 0);
    return scheduled === 0 ? null : calculateCompletionRate(completed, scheduled);
  };
  const currentRate = rate(current) ?? 0;
  const previousRate = rate(previous);
  return { currentRate, previousRate, percentagePointDelta: previousRate === null ? null : currentRate - previousRate };
}

export function calculateWeekdayStats(dailyStats: readonly DailyStats[]): WeekdayStats[] {
  return Array.from({ length: 7 }, (_, weekday) => {
    const days = dailyStats.filter((day) => new Date(`${day.date}T00:00:00.000Z`).getUTCDay() === weekday);
    const scheduled = days.reduce((sum, day) => sum + day.scheduled, 0);
    const completed = days.reduce((sum, day) => sum + day.completed, 0);
    return { weekday, scheduled, completed, completionRate: scheduled === 0 ? null : calculateCompletionRate(completed, scheduled) };
  });
}

export function calculateDayTaskStats(tasks: readonly DayTask[], startDateKey: string, endDateKey: string, timeZone: string): DayTaskStats {
  assertDateKey(startDateKey); assertDateKey(endDateKey);
  const assigned = tasks.filter((task) => task.task_date >= startDateKey && task.task_date <= endDateKey);
  const completed = assigned.filter((task) => getDayTaskCompletionDate(task, timeZone));
  const lateDays = completed.map((task) => {
    const completionDate = getDayTaskCompletionDate(task, timeZone)!;
    let days = 0;
    for (let date = task.task_date; date < completionDate; date = addCalendarDays(date, 1)) days += 1;
    return days;
  });
  const open = tasks.filter((task) => task.task_date < endDateKey && !getDayTaskCompletionDate(task, timeZone));
  const openAges = open.map((task) => {
    let days = 0;
    for (let date = task.task_date; date < endDateKey; date = addCalendarDays(date, 1)) days += 1;
    return days;
  });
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

export function calculateStreak(
  habit: Habit,
  completions: HabitCompletion[],
  endDateKey: string,
  timeZone: string,
  breakDays?: ReadonlySet<string>
): { current: number; longest: number } {
  assertDateKey(endDateKey);
  if (habit.schedule_type === 'times_per_week') {
    const createdDate = habit.created_at ? dateKeyFromTimestamp(habit.created_at, timeZone) : endDateKey;
    const firstWeek = startOfMondayWeek(createdDate);
    const lastWeek = startOfMondayWeek(endDateKey);
    const successful = new Set<string>();
    // All-break weeks are skipped: they neither extend nor break the streak.
    const skipped = new Set<string>();
    for (let week = firstWeek; week <= lastWeek; week = addCalendarDays(week, 7)) {
      const progress = getWeeklyQuotaProgress(habit, completions, week, timeZone, breakDays);
      if (progress?.isBreakWeek) skipped.add(week);
      else if (progress?.isMet) successful.add(week);
    }
    let current = 0;
    let cursor = lastWeek;
    const currentWeekIsOpen = addCalendarDays(lastWeek, 6) > endDateKey && !successful.has(lastWeek);
    if (currentWeekIsOpen) cursor = addCalendarDays(cursor, -7);
    while (cursor >= firstWeek && (successful.has(cursor) || skipped.has(cursor))) {
      if (successful.has(cursor)) current += 1;
      cursor = addCalendarDays(cursor, -7);
    }
    let longest = 0; let run = 0;
    for (let week = firstWeek; week <= lastWeek; week = addCalendarDays(week, 7)) {
      if (skipped.has(week)) continue;
      if (successful.has(week)) { run += 1; longest = Math.max(longest, run); } else if (addCalendarDays(week, 6) <= endDateKey) run = 0;
    }
    return { current, longest };
  }
  const completedDates = new Set(
    completions
      .filter((c) => isHabitCompletionComplete(habit, c))
      .map((c) => c.completed_date)
  );

  let currentStreak = 0;
  let longestStreak = 0;
  let tempStreak = 0;
  let checkDate = endDateKey;

  for (let checked = 0; checked <= 365; checked++) {
    const isScheduled = isHabitDueOnDate(habit, checkDate, timeZone, breakDays);

    if (isScheduled) {
      if (completedDates.has(checkDate)) {
        currentStreak++;
      } else {
        break;
      }
    }
    checkDate = addCalendarDays(checkDate, -1);
  }

  const sortedCompletions = [...completions]
    .filter((c) => isHabitCompletionComplete(habit, c))
    .sort((a, b) => a.completed_date.localeCompare(b.completed_date));

  if (sortedCompletions.length > 0) {
    const lastDate = sortedCompletions[sortedCompletions.length - 1].completed_date;
    checkDate = sortedCompletions[0].completed_date;
    tempStreak = 0;

    while (checkDate <= lastDate) {
      const isScheduled = isHabitDueOnDate(habit, checkDate, timeZone, breakDays);

      if (isScheduled) {
        if (completedDates.has(checkDate)) {
          tempStreak++;
          longestStreak = Math.max(longestStreak, tempStreak);
        } else {
          tempStreak = 0;
        }
      }

      checkDate = addCalendarDays(checkDate, 1);
    }
  }

  return {
    current: currentStreak,
    longest: Math.max(longestStreak, currentStreak),
  };
}

export function calculateHabitStats(
  habit: Habit,
  completions: HabitCompletion[],
  startDateKey: string,
  endDateKey: string,
  timeZone: string,
  breakDays?: ReadonlySet<string>
): HabitStats {
  const habitCompletions = completions.filter((c) => c.habit_id === habit.id);
  const completedDates = new Set(
    habitCompletions
      .filter((c) => isHabitCompletionComplete(habit, c))
      .map((c) => c.completed_date)
  );

  let totalScheduled = 0;
  let totalCompleted = 0;
  const values: number[] = [];

  if (habit.schedule_type === 'times_per_week') {
    const firstWeek = startOfMondayWeek(startDateKey);
    const lastWeek = startOfMondayWeek(endDateKey);
    for (let week = firstWeek; week <= lastWeek; week = addCalendarDays(week, 7)) {
      const progress = getWeeklyQuotaProgress(habit, habitCompletions, week, timeZone, breakDays)!;
      if (progress.isBreakWeek) continue;
      const closed = progress.weekEnd <= endDateKey;
      if (closed || progress.isMet) {
        totalScheduled += 1;
        if (progress.isMet) totalCompleted += 1;
      }
    }
  } else {
    for (let day = startDateKey; day <= endDateKey; day = addCalendarDays(day, 1)) {
      if (isHabitDueOnDate(habit, day, timeZone, breakDays)) {
        totalScheduled++;
        if (completedDates.has(day)) totalCompleted++;
      }
    }
  }

  habitCompletions
    .filter((c) => isHabitCompletionComplete(habit, c) && c.value !== null)
    .forEach((c) => values.push(c.value!));

  const streaks = calculateStreak(habit, habitCompletions, endDateKey, timeZone, breakDays);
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
    averageValue:
      values.length > 0
        ? Math.round((values.reduce((a, b) => a + b, 0) / values.length) * 10) /
          10
        : undefined,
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
  assertDateKey(weekDateKey);
  const dayOfWeek = new Date(`${weekDateKey}T00:00:00.000Z`).getUTCDay();
  const weekStartKey = addCalendarDays(weekDateKey, dayOfWeek === 0 ? -6 : 1 - dayOfWeek);
  const weekEndKey = addCalendarDays(weekStartKey, 6);

  const dailyBreakdown = calculateDailyStats(
    habits,
    completions,
    weekStartKey,
    weekEndKey,
    timeZone,
    dayTasks,
    breakDays
  );

  const totalScheduled = dailyBreakdown.reduce(
    (sum, d) => sum + d.scheduled,
    0
  );
  const totalCompleted = dailyBreakdown.reduce(
    (sum, d) => sum + d.completed,
    0
  );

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
  const dailyStats = calculateDailyStats(
    habits,
    completions,
    startDateKey,
    endDateKey,
    timeZone,
    dayTasks,
    breakDays
  );

  const totalScheduled = dailyStats.reduce((sum, d) => sum + d.scheduled, 0);
  const totalCompleted = dailyStats.reduce((sum, d) => sum + d.completed, 0);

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
  const reversedDaily = [...dailyStats].reverse();

  for (const day of reversedDaily) {
    if (day.scheduled === 0) continue;
    if (day.completionRate === 100) {
      currentOverallStreak++;
    } else {
      break;
    }
  }

  return {
    totalHabits: habits.length,
    activeHabits: activeHabits.length,
    totalCompletions: totalCompleted,
    overallCompletionRate: calculateCompletionRate(
      totalCompleted,
      totalScheduled
    ),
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
  breakDays?: ReadonlySet<string>
): HabitStats[] {
  const stats = habits.map((h) =>
    calculateHabitStats(h, completions, startDateKey, endDateKey, timeZone, breakDays)
  );
  return stats
    .filter((s) => s.totalScheduled > 0)
    .sort((a, b) => b.completionRate - a.completionRate)
    .slice(0, limit);
}

export function getHabitsNeedingAttention(
  habits: Habit[],
  completions: HabitCompletion[],
  startDateKey: string,
  endDateKey: string,
  timeZone: string,
  limit: number = 5,
  breakDays?: ReadonlySet<string>
): HabitStats[] {
  const stats = habits.map((h) =>
    calculateHabitStats(h, completions, startDateKey, endDateKey, timeZone, breakDays)
  );
  return stats
    .filter((s) => s.totalScheduled > 0)
    .sort((a, b) => a.completionRate - b.completionRate)
    .slice(0, limit);
}

export function getCompletionTimeInsights(
  habits: Habit[],
  completions: HabitCompletion[],
  limit: number = 5,
  timeZone: string = 'UTC'
): CompletionTimeInsight[] {
  const habitMap = new Map(habits.map((habit) => [habit.id, habit]));
  const byHabit = new Map<string, CompletionTimeSample[]>();

  const addSample = (
    completion: HabitCompletion,
    minutes: number
  ) => {
    byHabit.set(completion.habit_id, [
      ...(byHabit.get(completion.habit_id) ?? []),
      { completedDate: completion.completed_date, minutes },
    ]);
  };

  completions.filter((completion) => {
    const habit = habitMap.get(completion.habit_id);
    return habit !== undefined && isHabitCompletionComplete(habit, completion);
  }).forEach((completion) => {
    const recordedTime = completion.completed_time?.match(/^(\d{2}):(\d{2})/);
    if (recordedTime) {
      const hour = Number(recordedTime[1]);
      const minute = Number(recordedTime[2]);
      if (hour >= 0 && hour < 24 && minute >= 0 && minute < 60 && habitMap.has(completion.habit_id)) {
        addSample(completion, hour * 60 + minute);
      }
      return;
    }
    const timestamp = completion.completed_at ?? completion.submitted_at ?? completion.created_at;
    if (!timestamp || !habitMap.has(completion.habit_id)) return;
    const date = new Date(timestamp);
    if (Number.isNaN(date.getTime())) return;
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone,
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(date);
    const hour = Number(parts.find((part) => part.type === 'hour')?.value);
    const minute = Number(parts.find((part) => part.type === 'minute')?.value);
    if (!Number.isInteger(hour) || !Number.isInteger(minute)) return;
    const minutes = hour * 60 + minute;
    addSample(completion, minutes);
  });

  return [...byHabit.entries()]
    .map(([habitId, samples]) => {
      const sorted = samples.map((sample) => sample.minutes).sort((a, b) => a - b);
      const lastCompleted = [...samples].sort(
        (a, b) => b.completedDate.localeCompare(a.completedDate)
      )[0];
      const medianMinutes = circularMedianMinutes(sorted)!;

      const targetMinutes = clockTimeToMinutes(
        habitMap.get(habitId)?.target_time
      );
      const onTimeSamples =
        targetMinutes === null
          ? []
          : samples.filter((sample) => sample.minutes <= targetMinutes);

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
              onTimeRate: Math.round(
                (onTimeSamples.length / samples.length) * 100
              ),
            }),
      };
    })
    .sort((a, b) => b.samples - a.samples || a.habitName.localeCompare(b.habitName))
    .slice(0, limit);
}

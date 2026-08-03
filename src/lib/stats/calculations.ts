import {
  differenceInDays,
  parseISO,
  startOfWeek,
  endOfWeek,
  eachDayOfInterval,
  format,
} from 'date-fns';
import type { Habit, HabitCompletion } from '@/types/database';
import { isHabitDueOnDate } from '@/lib/habits/scheduling';
import { clockTimeToMinutes } from '@/lib/habits/time';

export interface HabitStats {
  habitId: string;
  habitName: string;
  totalScheduled: number;
  totalCompleted: number;
  completionRate: number;
  currentStreak: number;
  longestStreak: number;
  averageValue?: number;
}

export interface DailyStats {
  date: string;
  scheduled: number;
  completed: number;
  completionRate: number;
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

export function calculateStreak(
  habit: Habit,
  completions: HabitCompletion[],
  endDate: Date = new Date()
): { current: number; longest: number } {
  const completedDates = new Set(
    completions.filter((c) => c.completed).map((c) => c.completed_date)
  );

  let currentStreak = 0;
  let longestStreak = 0;
  let tempStreak = 0;
  let checkDate = new Date(endDate);

  while (true) {
    const dateStr = format(checkDate, 'yyyy-MM-dd');
    const isScheduled = isHabitDueOnDate(habit, checkDate);

    if (isScheduled) {
      if (completedDates.has(dateStr)) {
        currentStreak++;
      } else {
        break;
      }
    }

    checkDate = new Date(checkDate.getTime() - 24 * 60 * 60 * 1000);

    if (differenceInDays(endDate, checkDate) > 365) break;
  }

  const sortedCompletions = [...completions]
    .filter((c) => c.completed)
    .sort((a, b) => a.completed_date.localeCompare(b.completed_date));

  if (sortedCompletions.length > 0) {
    const startDate = parseISO(sortedCompletions[0].completed_date);
    const lastDate = parseISO(
      sortedCompletions[sortedCompletions.length - 1].completed_date
    );

    checkDate = new Date(startDate);
    tempStreak = 0;

    while (checkDate <= lastDate) {
      const dateStr = format(checkDate, 'yyyy-MM-dd');
      const isScheduled = isHabitDueOnDate(habit, checkDate);

      if (isScheduled) {
        if (completedDates.has(dateStr)) {
          tempStreak++;
          longestStreak = Math.max(longestStreak, tempStreak);
        } else {
          tempStreak = 0;
        }
      }

      checkDate = new Date(checkDate.getTime() + 24 * 60 * 60 * 1000);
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
  startDate: Date,
  endDate: Date
): HabitStats {
  const habitCompletions = completions.filter((c) => c.habit_id === habit.id);
  const completedDates = new Set(
    habitCompletions.filter((c) => c.completed).map((c) => c.completed_date)
  );

  let totalScheduled = 0;
  let totalCompleted = 0;
  const values: number[] = [];

  const days = eachDayOfInterval({ start: startDate, end: endDate });

  for (const day of days) {
    if (isHabitDueOnDate(habit, day)) {
      totalScheduled++;
      const dateStr = format(day, 'yyyy-MM-dd');
      if (completedDates.has(dateStr)) {
        totalCompleted++;
      }
    }
  }

  habitCompletions
    .filter((c) => c.completed && c.value !== null)
    .forEach((c) => values.push(c.value!));

  const streaks = calculateStreak(habit, habitCompletions, endDate);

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
  };
}

export function calculateDailyStats(
  habits: Habit[],
  completions: HabitCompletion[],
  startDate: Date,
  endDate: Date
): DailyStats[] {
  const completionsByDate = new Map<string, Set<string>>();

  completions
    .filter((c) => c.completed)
    .forEach((c) => {
      if (!completionsByDate.has(c.completed_date)) {
        completionsByDate.set(c.completed_date, new Set());
      }
      completionsByDate.get(c.completed_date)!.add(c.habit_id);
    });

  const days = eachDayOfInterval({ start: startDate, end: endDate });

  return days.map((day) => {
    const dateStr = format(day, 'yyyy-MM-dd');
    const scheduledHabits = habits.filter((h) => isHabitDueOnDate(h, day));
    const completedHabits = completionsByDate.get(dateStr) || new Set();
    const completed = scheduledHabits.filter((h) =>
      completedHabits.has(h.id)
    ).length;

    return {
      date: dateStr,
      scheduled: scheduledHabits.length,
      completed,
      completionRate: calculateCompletionRate(
        completed,
        scheduledHabits.length
      ),
    };
  });
}

export function calculateWeeklyStats(
  habits: Habit[],
  completions: HabitCompletion[],
  weekDate: Date
): WeeklyStats {
  const weekStart = startOfWeek(weekDate, { weekStartsOn: 1 });
  const weekEnd = endOfWeek(weekDate, { weekStartsOn: 1 });

  const dailyBreakdown = calculateDailyStats(
    habits,
    completions,
    weekStart,
    weekEnd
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
    weekStart: format(weekStart, 'yyyy-MM-dd'),
    weekEnd: format(weekEnd, 'yyyy-MM-dd'),
    totalScheduled,
    totalCompleted,
    completionRate: calculateCompletionRate(totalCompleted, totalScheduled),
    dailyBreakdown,
  };
}

export function calculateOverallStats(
  habits: Habit[],
  completions: HabitCompletion[],
  startDate: Date,
  endDate: Date
): OverallStats {
  const activeHabits = habits.filter((h) => h.is_active);
  const dailyStats = calculateDailyStats(
    habits,
    completions,
    startDate,
    endDate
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
  startDate: Date,
  endDate: Date,
  limit: number = 5
): HabitStats[] {
  const stats = habits.map((h) =>
    calculateHabitStats(h, completions, startDate, endDate)
  );
  return stats
    .filter((s) => s.totalScheduled > 0)
    .sort((a, b) => b.completionRate - a.completionRate)
    .slice(0, limit);
}

export function getHabitsNeedingAttention(
  habits: Habit[],
  completions: HabitCompletion[],
  startDate: Date,
  endDate: Date,
  limit: number = 5
): HabitStats[] {
  const stats = habits.map((h) =>
    calculateHabitStats(h, completions, startDate, endDate)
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

  completions.filter((completion) => completion.completed).forEach((completion) => {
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
      const middle = Math.floor(sorted.length / 2);
      const medianMinutes = sorted.length % 2 === 1
        ? sorted[middle]
        : Math.round((sorted[middle - 1] + sorted[middle]) / 2);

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

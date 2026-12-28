import type { Habit, HabitCompletion, ScheduleType } from '@/types/database';
import { addCalendarDays, assertDateKey, calendarDaysBetween, dateKeyFromTimestamp, startOfCalendarWeek as startOfMondayWeek } from '@/lib/calendar-date';
import { isHabitCompletionComplete } from './status';

function utcDayOfWeek(dateKey: string): number { return new Date(`${dateKey}T00:00:00.000Z`).getUTCDay(); }

/** Why the rules below could not use this schedule, or null when they can. For schedules that come from a file. */
export function scheduleConfigProblem(type: ScheduleType, config: unknown): string | null {
  const { days, times, interval, start_date: startDate } = (config ?? {}) as Record<string, unknown>;
  if (type === 'specific_days') {
    if (!Array.isArray(days)) return 'specific_days requires days array';
    if (!days.every((day) => Number.isInteger(day) && day >= 0 && day <= 6)) return 'days must be numbers 0-6';
  }
  if (type === 'times_per_week' && !(Number.isInteger(times) && (times as number) >= 1)) return 'times_per_week requires times > 0';
  if (type === 'every_x_days') {
    if (!(Number.isInteger(interval) && (interval as number) >= 1)) return 'every_x_days requires interval > 0';
    try { assertDateKey(startDate as string); } catch { return 'every_x_days requires a start_date like 2026-01-31'; }
  }
  return null;
}

/** Break days (local date keys) are never due; logging on them stays allowed (isHabitAvailableOnDate ignores breaks). */
export function isHabitDueOnDate(habit: Habit, dateKey: string, timeZone: string, breakDays?: ReadonlySet<string>): boolean {
  assertDateKey(dateKey);
  if (dateKey < dateKeyFromTimestamp(habit.created_at, timeZone)) return false;
  if (breakDays?.has(dateKey)) return false;
  switch (habit.schedule_type) {
    case 'daily': return true;
    // Weekly quotas are intentionally not daily-scored. They are available to
    // log on any post-creation date, but live in a separate weekly denominator.
    case 'times_per_week': return false;
    case 'specific_days': return (habit.schedule_config as { days?: number[] }).days?.includes(utcDayOfWeek(dateKey)) ?? false;
    case 'every_x_days': {
      const config = habit.schedule_config as { interval?: number; start_date?: string };
      if (!config.interval || !config.start_date || !Number.isInteger(config.interval) || config.interval < 1) return false;
      assertDateKey(config.start_date);
      const difference = calendarDaysBetween(config.start_date, dateKey);
      return difference >= 0 && difference % config.interval === 0;
    }
  }
}

export function isHabitAvailableOnDate(habit: Habit, dateKey: string, timeZone: string): boolean {
  assertDateKey(dateKey);
  if (dateKey < dateKeyFromTimestamp(habit.created_at, timeZone)) return false;
  return habit.schedule_type === 'times_per_week' || isHabitDueOnDate(habit, dateKey, timeZone);
}

export interface HabitDayScore {
  scheduled: boolean;
  completed: boolean;
  onTime: boolean;
  /** A late entry on an optional day counts in rates but neither extends nor ends a streak. */
  isStreakNeutral?: boolean;
}

/** Daily scoring: done work counts even off schedule or on a break; only a due day can be missed.
 * Weekly quotas have their own denominator. Activity/privacy filtering belongs to the caller, so an archived
 * habit's own history can still be scored. A late completion counts toward rates, but never an on-time streak. */
export function getHabitDayScore(
  habit: Habit,
  completion: HabitCompletion | null | undefined,
  dateKey: string,
  timeZone: string,
  breakDays?: ReadonlySet<string>,
): HabitDayScore {
  assertDateKey(dateKey);
  if (habit.schedule_type === 'times_per_week' || dateKey < dateKeyFromTimestamp(habit.created_at, timeZone)) {
    return { scheduled: false, completed: false, onTime: false };
  }
  const completed = completion?.habit_id === habit.id && completion.completed_date === dateKey
    && isHabitCompletionComplete(habit, completion);
  const due = isHabitDueOnDate(habit, dateKey, timeZone, breakDays);
  return {
    ...(completed && completion?.completed_late === true && !due ? { isStreakNeutral: true } : {}),
    scheduled: completed || due,
    completed,
    onTime: completed && completion?.completed_late !== true,
  };
}

export { startOfMondayWeek };

interface WeeklyQuotaProgress {
  weekStart: string;
  weekEnd: string;
  target: number;
  completed: number;
  remaining: number;
  isMet: boolean;
  /** All existing days are breaks and the plain quota was not reached: skipped (target 0, isMet true). */
  isBreakWeek: boolean;
}

/** A times_per_week habit's weekly quota (at least 1). */
export function weeklyQuotaOf(habit: Pick<Habit, 'schedule_config'>): number {
  return Math.max(1, Math.floor((habit.schedule_config as { times?: number }).times ?? 1));
}

export function getWeeklyQuotaProgress(
  habit: Habit,
  completions: readonly HabitCompletion[],
  dateKey: string,
  timeZone: string,
  breakDays?: ReadonlySet<string>,
): WeeklyQuotaProgress | null {
  if (habit.schedule_type !== 'times_per_week') return null;
  const weekStart = startOfMondayWeek(dateKey);
  const weekEnd = addCalendarDays(weekStart, 6);
  const createdDate = dateKeyFromTimestamp(habit.created_at, timeZone);
  const quota = weeklyQuotaOf(habit);
  // From the habit's first week on, target = min(quota, days of the week on/after its first day that are not break
  // days). A week with none left is skipped unless its done entries reach the plain quota.
  // Weeks wholly before the first day keep the plain quota.
  let availableDays = 0;
  for (let day = weekStart; day <= weekEnd; day = addCalendarDays(day, 1)) {
    if (day >= createdDate && !breakDays?.has(day)) availableDays += 1;
  }
  const dates = new Set(
    completions
      .filter((completion) => completion.habit_id === habit.id)
      .filter((completion) => completion.completed_date >= weekStart && completion.completed_date <= weekEnd)
      .filter((completion) => completion.completed_date >= createdDate)
      .filter((completion) => isHabitCompletionComplete(habit, completion))
      .map((completion) => completion.completed_date),
  );
  const allBreak = weekEnd >= createdDate && availableDays === 0;
  const isBreakWeek = allBreak && dates.size < quota;
  const target = weekEnd < createdDate || (allBreak && !isBreakWeek) ? quota : Math.min(quota, availableDays);
  const completed = habit.allow_over_target ? dates.size : Math.min(dates.size, target);
  return { weekStart, weekEnd, target, completed, remaining: Math.max(0, target - completed), isMet: completed >= target, isBreakWeek };
}

/**
 * Home hides a weekly quota habit once completions dated strictly before `dateKey` already met its quota for that
 * week, so the day the quota is reached keeps the row (a mistaken tick can be undone) and it returns the next week.
 * Uses the same target, break and counting rules as getWeeklyQuotaProgress; a break week (target 0) is never hidden,
 * and `allow_over_target` habits are never hidden.
 */
export function isWeeklyQuotaHiddenOn(
  habit: Habit,
  completions: readonly HabitCompletion[],
  dateKey: string,
  timeZone: string,
  breakDays?: ReadonlySet<string>,
): boolean {
  if (habit.schedule_type !== 'times_per_week' || habit.allow_over_target) return false;
  const earlier = completions.filter((completion) => completion.completed_date < dateKey);
  const progress = getWeeklyQuotaProgress(habit, earlier, dateKey, timeZone, breakDays);
  return Boolean(progress && !progress.isBreakWeek && progress.isMet);
}

export function getHabitsDueOnDate(habits: readonly Habit[], dateKey: string, timeZone: string, breakDays?: ReadonlySet<string>): Habit[] {
  return habits.filter((habit) => isHabitDueOnDate(habit, dateKey, timeZone, breakDays));
}

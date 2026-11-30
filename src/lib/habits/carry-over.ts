// Carry-over: a missed specific_days / every_x_days occurrence stays open until the habit's next scheduled day.
// Pure helper shared by Home (which scheduled day to offer) and recordCompletion (which late write to accept).
import { addCalendarDays, assertDateKey, dateKeyFromTimestamp } from '@/lib/calendar-date';
import type { Habit, HabitCompletion, ScheduleType } from '@/types/database';
import { HABIT_LATENESS_LOOKBACK_DAYS } from './lateness';
import { isHabitDueOnDate } from './schedule-rules';
import { isHabitCompletionComplete } from './status';

export function scheduleSupportsCarryOver(scheduleType: ScheduleType): boolean {
  return scheduleType === 'specific_days' || scheduleType === 'every_x_days';
}

/**
 * The scheduled day a carry-over habit may still be completed for today, ignoring whether it is already done:
 * M = the most recent scheduled day before todayKey, searched back at most HABIT_LATENESS_LOOKBACK_DAYS days (the
 * lateness history Home loads; an older M, e.g. a long every_x_days interval, is never carried). Null when the
 * habit has carry_over off or another schedule, today is a break day or itself a scheduled day, M is a break day,
 * or no scheduled day exists between the habit's first local day and the bound.
 */
export function getCarryOverDateKey(habit: Habit, todayKey: string, timeZone: string, breakDays?: ReadonlySet<string>): string | null {
  assertDateKey(todayKey);
  if (!habit.carry_over || !scheduleSupportsCarryOver(habit.schedule_type)) return null;
  if (breakDays?.has(todayKey) || isHabitDueOnDate(habit, todayKey, timeZone)) return null;
  const firstDayKey = dateKeyFromTimestamp(habit.created_at, timeZone);
  const bound = addCalendarDays(todayKey, -HABIT_LATENESS_LOOKBACK_DAYS);
  // Breaks are checked after finding M, so a break on the latest scheduled day ends the carry instead of reaching
  // further back. isHabitDueOnDate is false before the first day, which also ends the search there.
  for (let date = addCalendarDays(todayKey, -1); date >= bound && date >= firstDayKey; date = addCalendarDays(date, -1)) {
    if (isHabitDueOnDate(habit, date, timeZone)) return breakDays?.has(date) ? null : date;
  }
  return null;
}

/** The single latest missed scheduled day still open today (see getCarryOverDateKey), or null once it has a done entry. */
export function getCarriedMiss(
  habit: Habit,
  completions: readonly HabitCompletion[],
  todayKey: string,
  timeZone: string,
  breakDays?: ReadonlySet<string>,
): { missedDateKey: string } | null {
  const missedDateKey = getCarryOverDateKey(habit, todayKey, timeZone, breakDays);
  if (!missedDateKey) return null;
  const done = completions.some((completion) => completion.habit_id === habit.id && completion.completed_date === missedDateKey && isHabitCompletionComplete(habit, completion));
  return done ? null : { missedDateKey };
}

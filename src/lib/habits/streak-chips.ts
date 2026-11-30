import { dateKeyFromTimestamp } from '@/lib/calendar-date';
import { currentOnTimeStreak, type OnTimeStreak } from '@/lib/stats/calculations';
import type { Habit, HabitCompletion } from '@/types/database';
import { habitDaysLate, habitLatenessHistoryStart } from './lateness';

/**
 * Streak chips as of todayKey from the lateness history (habitLatenessHistoryStart(todayKey) through todayKey):
 * only streaks of 2 or more, and none for a late habit (Late takes the slot on Home, so a habit never shows both).
 */
export function streakChipsAsOf(
  habits: readonly Habit[],
  history: readonly HabitCompletion[],
  todayKey: string,
  timeZone: string,
  breakDays?: ReadonlySet<string>,
): Record<string, OnTimeStreak> {
  const windowStartKey = habitLatenessHistoryStart(todayKey);
  const result: Record<string, OnTimeStreak> = {};
  for (const habit of habits) {
    if (habitDaysLate(habit, history, todayKey, timeZone, dateKeyFromTimestamp(habit.created_at, timeZone), breakDays) > 0) continue;
    const streak = currentOnTimeStreak(habit, history, todayKey, timeZone, breakDays, windowStartKey, todayKey);
    if (streak.count >= 2) result[habit.id] = streak;
  }
  return result;
}

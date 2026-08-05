import type { Habit } from '@/types/database';
import { assertDateKey, dateKeyFromTimestamp } from '@/lib/calendar-date';

function utcDayOfWeek(dateKey: string): number { return new Date(`${dateKey}T00:00:00.000Z`).getUTCDay(); }
function daysBetween(start: string, end: string): number { return Math.round((Date.parse(`${end}T00:00:00.000Z`) - Date.parse(`${start}T00:00:00.000Z`)) / 86_400_000); }

export function isHabitDueOnDate(habit: Habit, dateKey: string, timeZone: string): boolean {
  assertDateKey(dateKey);
  if (dateKey < dateKeyFromTimestamp(habit.created_at, timeZone)) return false;
  switch (habit.schedule_type) {
    case 'daily': case 'times_per_week': return true;
    case 'specific_days': return (habit.schedule_config as { days?: number[] }).days?.includes(utcDayOfWeek(dateKey)) ?? false;
    case 'every_x_days': {
      const config = habit.schedule_config as { interval?: number; start_date?: string };
      if (!config.interval || !config.start_date || !Number.isInteger(config.interval) || config.interval < 1) return false;
      assertDateKey(config.start_date);
      const difference = daysBetween(config.start_date, dateKey);
      return difference >= 0 && difference % config.interval === 0;
    }
  }
}

export function getHabitsDueOnDate(habits: readonly Habit[], dateKey: string, timeZone: string): Habit[] {
  return habits.filter((habit) => isHabitDueOnDate(habit, dateKey, timeZone));
}

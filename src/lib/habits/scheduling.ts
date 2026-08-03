import {
  differenceInDays,
  getDay,
  parseISO,
  startOfDay,
  format,
} from 'date-fns';
import type { Habit, HabitCompletion } from '@/types/database';

export function isHabitDueOnDate(habit: Habit, date: Date): boolean {
  if (format(date, 'yyyy-MM-dd') < format(parseISO(habit.created_at), 'yyyy-MM-dd')) {
    return false;
  }

  const { schedule_type, schedule_config } = habit;

  switch (schedule_type) {
    case 'daily':
      return true;

    case 'specific_days': {
      const config = schedule_config as { days?: number[] };
      const dayOfWeek = getDay(date);
      return config.days?.includes(dayOfWeek) ?? false;
    }

    case 'times_per_week':
      return true;

    case 'every_x_days': {
      const config = schedule_config as {
        interval?: number;
        start_date?: string;
      };
      if (!config.interval || !config.start_date) {
        return false;
      }

      const startDate = startOfDay(parseISO(config.start_date));
      const checkDate = startOfDay(date);

      if (checkDate < startDate) {
        return false;
      }

      const daysDiff = differenceInDays(checkDate, startDate);
      return daysDiff % config.interval === 0;
    }

    default:
      return false;
  }
}

export function getHabitsDueOnDate(habits: Habit[], date: Date): Habit[] {
  return habits.filter((habit) => isHabitDueOnDate(habit, date));
}

export function calculateCompletionPercentage(
  habits: Habit[],
  completions: HabitCompletion[],
  date: Date
): number | null {
  const dueHabits = getHabitsDueOnDate(habits, date);

  if (dueHabits.length === 0) {
    return null;
  }

  const dateStr = format(date, 'yyyy-MM-dd');
  const completedHabitIds = new Set(
    completions
      .filter(
        (completion) =>
          completion.completed_date === dateStr && completion.completed
      )
      .map((completion) => completion.habit_id)
  );
  const totalCompleted = dueHabits.filter((habit) =>
    completedHabitIds.has(habit.id)
  ).length;

  return (totalCompleted / dueHabits.length) * 100;
}

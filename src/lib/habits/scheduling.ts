import {
  differenceInDays,
  getDay,
  startOfWeek,
  endOfWeek,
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

  let totalRequired = 0;
  let totalCompleted = 0;

  for (const habit of dueHabits) {
    if (habit.schedule_type === 'times_per_week') {
      const config = habit.schedule_config as { times?: number };
      const requiredTimes = config.times ?? 1;

      const weekStart = startOfWeek(date, { weekStartsOn: 1 });
      const weekEnd = endOfWeek(date, { weekStartsOn: 1 });

      const weekCompletions = completions.filter((c) => {
        if (c.habit_id !== habit.id) return false;
        const compDate = parseISO(c.completed_date);
        return compDate >= weekStart && compDate <= weekEnd && c.completed;
      });

      totalRequired += requiredTimes;
      totalCompleted += Math.min(weekCompletions.length, requiredTimes);
    } else {
      totalRequired += 1;
      const dateStr = date.toISOString().split('T')[0];
      const completion = completions.find(
        (c) => c.habit_id === habit.id && c.completed_date === dateStr
      );
      if (completion?.completed) {
        totalCompleted += 1;
      }
    }
  }

  return totalRequired > 0 ? (totalCompleted / totalRequired) * 100 : 0;
}

import type { DayTask, Habit, HabitCompletion } from '@/types/database';
import { calculateDailyProgress } from '@/lib/daily-progress';

export {
  isHabitDueOnDate,
  isHabitAvailableOnDate,
  getHabitsDueOnDate,
  getWeeklyQuotaProgress,
  isWeeklyQuotaHiddenOn,
  startOfMondayWeek,
} from './schedule-rules';

export function calculateCompletionPercentage(
  habits: Habit[],
  completions: HabitCompletion[],
  dateKey: string,
  timeZone: string,
  dayTasks: DayTask[] = []
): number | null {
  return calculateDailyProgress({ habits, completions, dateKey, timeZone, dayTasks })
    .completionPercentage;
}

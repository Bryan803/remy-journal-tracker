export {
  calculateCompletionRate,
  calculateStreak,
  calculateHabitStats,
  calculateDailyStats,
  calculateWeeklyStats,
  calculateOverallStats,
  getTopHabits,
  getHabitsNeedingAttention,
  getCompletionTimeInsights,
} from './calculations';

export {
  calculateDailyProgress,
  calculateDailyProgressFromIndex,
  createDailyProgressIndex,
  getAssignedDayTasks,
  getCarryoverDayTasksAsOf,
  getDayTaskCompletionDate,
  isDayTaskCompleteAsOf,
  isDayTaskComplete,
} from '@/lib/daily-progress';

export type {
  HabitStats,
  DailyStats,
  WeeklyStats,
  OverallStats,
  CompletionTimeInsight,
} from './calculations';

export type { DailyProgress, DailyProgressIndex, DailyProgressInput } from '@/lib/daily-progress';

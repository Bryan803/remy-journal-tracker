export {
  calculateCompletionRate,
  calculateStreak,
  currentOnTimeStreak,
  isOnTimeDone,
  calculateHabitStats,
  calculateDailyStats,
  calculateWeeklyStats,
  calculateOverallStats,
  getTopHabits,
  getHabitsNeedingAttention,
  getCompletionTimeInsights,
  previousPeriodRange,
  comparePeriods,
  calculateWeekdayStats,
  calculateDayTaskStats,
  circularMedianMinutes,
} from './calculations';

export {
  buildStatisticsAnalyticsModel,
  filterHabitsForScope,
} from './analytics';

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
  PeriodComparison,
  WeekdayStats,
  DayTaskStats,
} from './calculations';

export type {
  AnalyticsCategoryRow,
  AnalyticsHabitRow,
  HabitTargetComparison,
  StatisticsAnalyticsModel,
  StatisticsHabit,
  StatisticsRange,
  StatisticsRangePreset,
  StatisticsScope,
} from './analytics';

export type { DailyProgress, DailyProgressIndex, DailyProgressInput } from '@/lib/daily-progress';

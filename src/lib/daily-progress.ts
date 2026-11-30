import type { DayTask, DayTaskAssignmentEvent, Habit, HabitCompletion } from '@/types/database';
import { getHabitsDueOnDate } from '@/lib/habits/schedule-rules';
import { isHabitCompletionComplete } from '@/lib/habits/status';
import { assertDateKey, dateKeyFromTimestamp } from '@/lib/calendar-date';

export { assertDateKey, dateKeyFromDate, dateKeyFromTimestamp } from '@/lib/calendar-date';

export interface DailyProgressInput {
  /** Calendar date stored by DATE columns; never derived in the server timezone. */
  dateKey: string;
  /** The profile timezone used only for timestamp-to-date conversion. */
  timeZone: string;
  habits: Habit[];
  completions: HabitCompletion[];
  dayTasks?: DayTask[];
  /** Local break days: nothing is scheduled on them (habits or assigned day tasks). */
  breakDays?: ReadonlySet<string>;
}

export interface DailyProgress {
  date: string;
  habitsScheduled: number;
  habitsCompleted: number;
  dayTasksScheduled: number;
  dayTasksCompleted: number;
  carryoverTasks: number;
  scheduled: number;
  completed: number;
  completionPercentage: number | null;
  completionRate: number;
  /** A break day: never scored (scheduled 0, percentage null) and shown with the calendar 'break' status. */
  isBreak: boolean;
}

export interface DailyProgressIndex {
  habits: Habit[];
  timeZone: string;
  completionsByDate: ReadonlyMap<string, ReadonlyMap<string, HabitCompletion>>;
  assignedTasksByDate: ReadonlyMap<string, readonly DayTask[]>;
  tasksByAssignedDate: readonly DayTask[];
  breakDays?: ReadonlySet<string>;
}

/** Resolves completion using the same type-specific semantics as the task card. */
export function getDayTaskCompletionDate(task: DayTask, timeZone: string): string | undefined {
  if (!isDayTaskComplete(task)) return undefined;
  if (task.state_date) return task.state_date;
  const timestamp = task.completed_at ?? task.submitted_at;
  return timestamp ? dateKeyFromTimestamp(timestamp, timeZone) : task.task_date;
}

export function isDayTaskComplete(task: DayTask): boolean {
  if (task.type === 'track') {
    return (task.current_value ?? 0) >= (task.target_value ?? 1);
  }
  if (task.type === 'time') return Boolean(task.completed_time);
  return Boolean(task.completed_at);
}

export function isDayTaskCompleteAsOf(task: DayTask, dateKey: string, timeZone: string): boolean {
  assertDateKey(dateKey);
  const completionDate = getDayTaskCompletionDate(task, timeZone);
  return completionDate !== undefined && completionDate <= dateKey;
}

export function getAssignedDayTasks(tasks: readonly DayTask[], dateKey: string): DayTask[] {
  assertDateKey(dateKey);
  return tasks.filter((task) => task.task_date === dateKey);
}

/** Resolves explicit assignment history as of the end of a selected local day. */
export function getTaskAssignmentDateAsOf(task: DayTask, events: readonly DayTaskAssignmentEvent[], dateKey: string, timeZone: string): string | undefined {
  assertDateKey(dateKey);
  const event = events.filter((item) => item.task_id === task.id && dateKeyFromTimestamp(item.effective_at, timeZone) <= dateKey).sort((a, b) => b.effective_at.localeCompare(a.effective_at))[0];
  return event?.assigned_date;
}

export function getCarryoverDayTasksAsOf(tasks: readonly DayTask[], dateKey: string, timeZone: string): DayTask[] {
  assertDateKey(dateKey);
  return tasks.filter((task) => task.task_date < dateKey && !isDayTaskCompleteAsOf(task, dateKey, timeZone));
}

export function createDailyProgressIndex({ habits, completions, dayTasks = [], timeZone, breakDays }: Omit<DailyProgressInput, 'dateKey'>): DailyProgressIndex {
  // The calculator receives already-filtered visible/active habits. It never applies privacy or activity filtering itself.
  const completionsByDate = new Map<string, Map<string, HabitCompletion>>();
  for (const completion of completions) {
    assertDateKey(completion.completed_date);
    const byHabit = completionsByDate.get(completion.completed_date) ?? new Map<string, HabitCompletion>();
    byHabit.set(completion.habit_id, completion);
    completionsByDate.set(completion.completed_date, byHabit);
  }
  return withDailyProgressDayTasks({ habits, timeZone, completionsByDate, assignedTasksByDate: new Map(), tasksByAssignedDate: [], breakDays }, dayTasks);
}

/** Reuses an index's habit/completion lookups with a different day-task set (e.g. one calendar cell's assigned tasks). */
export function withDailyProgressDayTasks(index: DailyProgressIndex, dayTasks: readonly DayTask[]): DailyProgressIndex {
  const assignedTasksByDate = new Map<string, DayTask[]>();
  for (const task of dayTasks) {
    assertDateKey(task.task_date);
    const assigned = assignedTasksByDate.get(task.task_date) ?? [];
    assigned.push(task);
    assignedTasksByDate.set(task.task_date, assigned);
  }
  return { ...index, assignedTasksByDate, tasksByAssignedDate: [...dayTasks].sort((a, b) => a.task_date.localeCompare(b.task_date)) };
}

export function calculateDailyProgress(input: DailyProgressInput): DailyProgress {
  const index = createDailyProgressIndex(input);
  return calculateDailyProgressFromIndex({ dateKey: input.dateKey, index });
}

export function calculateDailyProgressFromIndex({ dateKey, index, carryoverTasks }: { dateKey: string; index: DailyProgressIndex; carryoverTasks?: number }): DailyProgress {
  assertDateKey(dateKey);
  const carryover = carryoverTasks ?? getCarryoverDayTasksAsOf(index.tasksByAssignedDate, dateKey, index.timeZone).length;
  if (index.breakDays?.has(dateKey)) {
    // Break days are rest by choice: even assigned day tasks do not make the day scored (they still carry over).
    return { date: dateKey, habitsScheduled: 0, habitsCompleted: 0, dayTasksScheduled: 0, dayTasksCompleted: 0, carryoverTasks: carryover, scheduled: 0, completed: 0, completionPercentage: null, completionRate: 0, isBreak: true };
  }
  const scheduledHabits = getHabitsDueOnDate(index.habits, dateKey, index.timeZone);
  const completionsByHabit = index.completionsByDate.get(dateKey);
  const habitsCompleted = scheduledHabits.filter((habit) => isHabitCompletionComplete(habit, completionsByHabit?.get(habit.id))).length;
  const assignedTasks = index.assignedTasksByDate.get(dateKey) ?? [];
  const dayTasksCompleted = assignedTasks.filter((task) => isDayTaskCompleteAsOf(task, dateKey, index.timeZone)).length;
  const habitsScheduled = scheduledHabits.length;
  const dayTasksScheduled = assignedTasks.length;
  const scheduled = habitsScheduled + dayTasksScheduled;
  const completed = habitsCompleted + dayTasksCompleted;
  const completionPercentage = scheduled === 0 ? null : (completed / scheduled) * 100;
  return { date: dateKey, habitsScheduled, habitsCompleted, dayTasksScheduled, dayTasksCompleted, carryoverTasks: carryover, scheduled, completed, completionPercentage, completionRate: completionPercentage === null ? 0 : Math.round(completionPercentage), isBreak: false };
}

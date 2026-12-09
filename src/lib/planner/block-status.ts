import { isDayTaskComplete } from '@/lib/daily-progress';
import { applyDayTaskStatesAsOf } from '@/lib/day-tasks/state';
import { isHabitCompletionComplete } from '@/lib/habits/status';
import type { DayTask, DayTaskState, Habit, HabitCompletion } from '@/types/database';
import type { PlannerBlockTaskStatus, PlannerHabitCompletion, PlannerOccurrence, PlannerWeekData } from '@/types/planner';

export function plannerHabitCompletionKey(habitId: string, dateKey: string) {
  return `${habitId}:${dateKey}`;
}

/** Completions of the given habits dated startDateKey..endDateKey, keyed by plannerHabitCompletionKey. Join columns are dropped. */
export function buildPlannerHabitCompletions(
  habits: readonly Habit[],
  rows: readonly (HabitCompletion & { habits?: unknown })[],
  startDateKey: string,
  endDateKey: string,
): Record<string, PlannerHabitCompletion> {
  const habitsById = new Map(habits.map((habit) => [habit.id, habit]));
  const result: Record<string, PlannerHabitCompletion> = {};
  for (const row of rows) {
    const habit = habitsById.get(row.habit_id);
    if (!habit || row.completed_date < startDateKey || row.completed_date > endDateKey) continue;
    const completion = { ...row };
    delete completion.habits;
    result[plannerHabitCompletionKey(habit.id, completion.completed_date)] = { ...completion, done: isHabitCompletionComplete(habit, completion) };
  }
  return result;
}

/** Day-task status as of todayKey (newest state on or before today wins), keyed by day-task id. */
export function buildPlannerBlockTaskStatus(
  tasks: readonly DayTask[],
  states: readonly DayTaskState[],
  todayKey: string,
): Record<string, PlannerBlockTaskStatus> {
  const result: Record<string, PlannerBlockTaskStatus> = {};
  for (const task of applyDayTaskStatesAsOf(tasks, states, todayKey)) {
    result[task.id] = {
      id: task.id, name: task.name, task_date: task.task_date, type: task.type, target_value: task.target_value, target_unit: task.target_unit,
      current_value: task.current_value, completed_time: task.completed_time, submitted_at: task.submitted_at, completed_at: task.completed_at,
      source_task_id: task.source_task_id ?? null, state_date: task.state_date ?? null, done: isDayTaskComplete(task),
    };
  }
  return result;
}

/**
 * Whether a block occurrence is done, from loaded week data (occurrence sourceId = block id): a task block when its day
 * task is complete as of today (blockTaskStatus), a habit block when the habit's completion on the date the occurrence
 * lands on is complete (habitCompletions). Anything else, or a status that was not loaded, is not done.
 */
export function plannerBlockDoneCheck(data: Pick<PlannerWeekData, 'blocks' | 'habitCompletions' | 'blockTaskStatus'>) {
  const { habitCompletions, blockTaskStatus } = data;
  const blockById = new Map(data.blocks.map((block) => [block.id, block]));
  return (occurrence: PlannerOccurrence) => {
    const block = blockById.get(occurrence.sourceId);
    if (occurrence.kind === 'task') return Boolean(block?.task_id && blockTaskStatus?.[block.task_id]?.done);
    if (occurrence.kind !== 'habit' || !block?.habit_id) return false;
    return Boolean(habitCompletions?.[plannerHabitCompletionKey(block.habit_id, occurrence.dateKey)]?.done);
  };
}

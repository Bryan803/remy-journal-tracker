import type { DayTask, DayTaskState } from '@/types/database';
import { assertDateKey } from '@/lib/calendar-date';

export function latestDayTaskState(
  taskId: string,
  states: readonly DayTaskState[],
  dateKey: string,
): DayTaskState | undefined {
  assertDateKey(dateKey);
  return states
    .filter((state) => state.task_id === taskId && state.state_date <= dateKey)
    .sort((a, b) => b.state_date.localeCompare(a.state_date) || b.updated_at.localeCompare(a.updated_at))[0];
}

/** Applies the latest persisted snapshot without changing the task definition. */
export function applyDayTaskStateAsOf(
  task: DayTask,
  states: readonly DayTaskState[],
  dateKey: string,
): DayTask {
  const state = latestDayTaskState(task.id, states, dateKey);
  if (!state) {
    return {
      ...task,
      current_value: task.type === 'track' ? 0 : null,
      completed_time: null,
      submitted_at: null,
      completed_at: null,
      state_date: undefined,
      note: null,
    };
  }
  return {
    ...task,
    current_value: task.type === 'track' ? state.current_value ?? 0 : null,
    completed_time: task.type === 'time' ? state.completed_time : null,
    submitted_at: state.submitted_at,
    completed_at: state.completed_at,
    state_date: state.state_date,
    note: state.note,
  };
}

export function applyDayTaskStatesAsOf(
  tasks: readonly DayTask[],
  states: readonly DayTaskState[],
  dateKey: string,
): DayTask[] {
  return tasks.map((task) => applyDayTaskStateAsOf(task, states, dateKey));
}

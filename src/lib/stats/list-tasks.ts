import { dateKeyFromTimestamp } from '@/lib/calendar-date';
import type { Task } from '@/types/database';

export interface ListTaskStats {
  completed: number;
  previousCompleted: number | null;
}

interface DateRange {
  startDateKey: string;
  endDateKey: string;
}

/** Counts completed list tasks per period; a task seen through both inputs counts once. */
export function calculateListTaskStats({
  tasks,
  linked,
  range,
  previous,
  timeZone,
}: {
  tasks: Pick<Task, 'id' | 'completed_at'>[];
  linked: { taskId: string; completedOn: string | null }[];
  range: DateRange;
  previous: DateRange | null;
  timeZone: string;
}): ListTaskStats {
  const completedOn = new Map<string, string>();
  for (const task of tasks) {
    if (task.completed_at) completedOn.set(task.id, dateKeyFromTimestamp(task.completed_at, timeZone));
  }
  for (const item of linked) {
    if (item.completedOn) completedOn.set(item.taskId, item.completedOn);
  }
  const count = (period: DateRange) =>
    [...completedOn.values()].filter((day) => day >= period.startDateKey && day <= period.endDateKey).length;
  return { completed: count(range), previousCompleted: previous ? count(previous) : null };
}

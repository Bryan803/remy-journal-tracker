import type { Task } from '@/types/database';

export function moveTask(tasks: readonly Task[], taskId: string, targetIndex: number): Task[] {
  const from = tasks.findIndex((task) => task.id === taskId);
  if (from < 0 || targetIndex < 0 || targetIndex >= tasks.length || from === targetIndex) return [...tasks];
  const next = [...tasks];
  const [moved] = next.splice(from, 1);
  next.splice(targetIndex, 0, { ...moved, is_manually_ranked: true });
  return next;
}

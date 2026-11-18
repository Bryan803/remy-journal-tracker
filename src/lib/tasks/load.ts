import { applyDayTaskStatesAsOf } from '@/lib/day-tasks/state';
import type { ListTask } from '@/lib/tasks/list';
import type { DayTask, DayTaskState, Task, TaskItem } from '@/types/database';

type Query = PromiseLike<{ data: unknown; error: { message: string } | null }>;

async function rows<T>(query: Query): Promise<T[]> {
  const { data, error } = await query;
  if (error) throw error instanceof Error ? error : new Error(error.message);
  return (data ?? []) as T[];
}

/** Open tasks Home reads: its card shows 5, after dropping tasks already on Home's day lists or done on their day. */
export const HOME_LIST_TASK_LIMIT = 25;

/**
 * Loads the caller's tasks with their checklist items (position order) and linked day task, with the
 * latest day_task_states row on or before `todayKey` applied. Four queries total, no per-task lookups.
 */
export async function loadListTasks(supabase: unknown, userId: string, todayKey: string): Promise<ListTask[]> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- hand-maintained types; same pattern as src/actions/tasks.ts
  const db = supabase as any;
  const tasks = await rows<Task>(db.from('tasks').select('*').eq('user_id', userId).order('rank').order('created_at'));
  return withDetails(db, userId, tasks, todayKey);
}

/**
 * Home's bounded read: the first HOME_LIST_TASK_LIMIT tasks with no `completed_at`, in list order, with
 * items and linked day task (state as of `todayKey`) for just those ids. Same shape as loadListTasks.
 */
export async function loadHomeListTasks(supabase: unknown, userId: string, todayKey: string): Promise<ListTask[]> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- hand-maintained types; same pattern as src/actions/tasks.ts
  const db = supabase as any;
  const tasks = await rows<Task>(
    db.from('tasks').select('*').eq('user_id', userId).is('completed_at', null).order('rank').order('created_at').limit(HOME_LIST_TASK_LIMIT),
  );
  return withDetails(db, userId, tasks, todayKey);
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- hand-maintained types; same pattern as src/actions/tasks.ts
async function withDetails(db: any, userId: string, tasks: Task[], todayKey: string): Promise<ListTask[]> {
  if (tasks.length === 0) return [];
  const taskIds = tasks.map((task) => task.id);
  const [items, dayTasks] = await Promise.all([
    rows<TaskItem>(db.from('task_items').select('*').eq('user_id', userId).in('task_id', taskIds).order('position').order('created_at')),
    rows<DayTask>(db.from('day_tasks').select('*').eq('user_id', userId).in('source_task_id', taskIds)),
  ]);
  const states = dayTasks.length
    ? await rows<DayTaskState>(db.from('day_task_states').select('*').eq('user_id', userId).in('task_id', dayTasks.map((task) => task.id)).lte('state_date', todayKey).order('state_date'))
    : [];

  const itemsByTask = new Map<string, TaskItem[]>();
  for (const item of [...items].sort((a, b) => a.position - b.position)) itemsByTask.set(item.task_id, [...(itemsByTask.get(item.task_id) ?? []), item]);
  const applied = applyDayTaskStatesAsOf(dayTasks, states, todayKey);
  const dayTaskBySource = new Map(applied.map((task) => [task.source_task_id as string, task]));

  return tasks.map((task) => ({ ...task, items: itemsByTask.get(task.id) ?? [], dayTask: dayTaskBySource.get(task.id) ?? null }));
}

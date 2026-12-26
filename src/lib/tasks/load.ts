import { applyDayTaskStatesAsOf } from '@/lib/day-tasks/state';
import { HOME_TASKS_SHOWN, homeCardTasks, type ListTask } from '@/lib/tasks/list';
import { selectAllPages } from '@/lib/supabase/paging';
import type { DayTask, DayTaskState, Task, TaskItem } from '@/types/database';

type Query<T> = PromiseLike<{ data: T[] | null; error: { message: string } | null }>;

async function allRows<T>(page: (from: number, to: number) => Query<T>): Promise<T[]> {
  const { data, error } = await selectAllPages<T>(page);
  if (error) throw error instanceof Error ? error : new Error(error.message);
  return data;
}

/** Ids per `in` filter: they travel in the request URL, which has a length limit. */
const IDS_PER_READ = 100;

/** Every row for `ids`, however many ids and rows there are. */
async function rowsFor<T>(ids: string[], page: (ids: string[], from: number, to: number) => Query<T>): Promise<T[]> {
  const chunks: string[][] = [];
  for (let at = 0; at < ids.length; at += IDS_PER_READ) chunks.push(ids.slice(at, at + IDS_PER_READ));
  return (await Promise.all(chunks.map((chunk) => allRows<T>((from, to) => page(chunk, from, to))))).flat();
}

/** Open tasks Home reads first: its card shows 5, after dropping tasks already on Home's day lists or done on their day. */
export const HOME_LIST_TASK_LIMIT = 25;

/**
 * Loads the caller's tasks with their checklist items (position order) and linked day task, with the
 * latest day_task_states row on or before `todayKey` applied. No per-task lookups.
 */
export async function loadListTasks(supabase: unknown, userId: string, todayKey: string): Promise<ListTask[]> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- hand-maintained types; same pattern as src/actions/tasks.ts
  const db = supabase as any;
  const tasks = await allRows<Task>((from, to) => db.from('tasks').select('*').eq('user_id', userId).order('rank').order('created_at').order('id').range(from, to));
  return withDetails(db, userId, tasks, todayKey);
}

/**
 * Home's bounded read: the first HOME_LIST_TASK_LIMIT tasks with no `completed_at`, in list order, with
 * items and linked day task (state as of `todayKey`). When too few of those can be shown (a linked task
 * done on its day keeps `completed_at` null), larger pages follow until enough can, or the tasks run out.
 */
export async function loadHomeListTasks(supabase: unknown, userId: string, todayKey: string): Promise<ListTask[]> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- hand-maintained types; same pattern as src/actions/tasks.ts
  const db = supabase as any;
  const loaded: ListTask[] = [];
  let showable = 0;
  for (let from = 0, size = HOME_LIST_TASK_LIMIT; ; from += size, size = IDS_PER_READ) {
    const { data, error }: Awaited<Query<Task>> = await db.from('tasks').select('*').eq('user_id', userId).is('completed_at', null)
      .order('rank').order('created_at').order('id').range(from, from + size - 1);
    if (error) throw error instanceof Error ? error : new Error(error.message);
    const page = await withDetails(db, userId, data ?? [], todayKey);
    // Open day tasks up to today are on Home's day lists.
    // shortcut: judged for today, so the card can run short while Home shows a later day; pass the viewed day if that matters.
    const onDayLists = page.flatMap(({ dayTask }) => (dayTask && dayTask.task_date <= todayKey ? [dayTask.id] : []));
    // The states read are all from today or before, so the time zone cannot change which tasks are done.
    const canShow = homeCardTasks(page, onDayLists, todayKey, 'UTC');
    loaded.push(...(from === 0 ? page : canShow));
    showable += canShow.length;
    if (showable >= HOME_TASKS_SHOWN || page.length < size) return loaded;
  }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- hand-maintained types; same pattern as src/actions/tasks.ts
async function withDetails(db: any, userId: string, tasks: Task[], todayKey: string): Promise<ListTask[]> {
  if (tasks.length === 0) return [];
  const taskIds = tasks.map((task) => task.id);
  const [items, dayTasks] = await Promise.all([
    rowsFor<TaskItem>(taskIds, (ids, from, to) => db.from('task_items').select('*').eq('user_id', userId).in('task_id', ids).order('position').order('created_at').order('id').range(from, to)),
    rowsFor<DayTask>(taskIds, (ids, from, to) => db.from('day_tasks').select('*').eq('user_id', userId).in('source_task_id', ids).order('id').range(from, to)),
  ]);
  const states = await rowsFor<DayTaskState>(dayTasks.map((task) => task.id), (ids, from, to) => db.from('day_task_states').select('*').eq('user_id', userId).in('task_id', ids).lte('state_date', todayKey).order('state_date').order('id').range(from, to));

  const itemsByTask = new Map<string, TaskItem[]>();
  for (const item of [...items].sort((a, b) => a.position - b.position)) itemsByTask.set(item.task_id, [...(itemsByTask.get(item.task_id) ?? []), item]);
  const applied = applyDayTaskStatesAsOf(dayTasks, states, todayKey);
  const dayTaskBySource = new Map(applied.map((task) => [task.source_task_id as string, task]));

  return tasks.map((task) => ({ ...task, items: itemsByTask.get(task.id) ?? [], dayTask: dayTaskBySource.get(task.id) ?? null }));
}

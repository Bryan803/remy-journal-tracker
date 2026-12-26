import { getDayTaskCompletionDate, isDayTaskCompleteAsOf } from '@/lib/daily-progress';
import { dateKeyFromTimestamp } from '@/lib/calendar-date';
import type { DayTask, Task, TaskItem } from '@/types/database';

/** `dayTask` is the linked day task with its latest state (on or before today) already applied. */
export interface ListTask extends Task { items: TaskItem[]; dayTask: DayTask | null }
type ListTaskKind = 'plain' | 'scheduled_yes_no' | 'scheduled_typed';

export interface ListTaskStatus {
  kind: ListTaskKind;
  done: boolean;
  completedOn: string | null;
  scheduledDate: string | null;
  carriedOver: boolean;
  progressLabel: string | null;
  itemsDone: number;
  itemsTotal: number;
}

const DONE_LIMIT = 50;
const LINE_MAX = 200;
const LINES_MAX = 500;

function progressLabel(dayTask: DayTask): string | null {
  if (dayTask.type === 'track') {
    const unit = dayTask.target_unit ? ` ${dayTask.target_unit}` : '';
    return `${dayTask.current_value ?? 0} / ${dayTask.target_value ?? 1}${unit}`;
  }
  if (dayTask.type === 'time') return dayTask.completed_time ? dayTask.completed_time.slice(0, 5) : 'Not yet';
  return null;
}

export function getListTaskStatus(task: ListTask, todayKey: string, timeZone: string): ListTaskStatus {
  const itemsTotal = task.items.length;
  const itemsDone = task.items.filter((item) => item.is_done).length;
  const { dayTask } = task;
  if (!dayTask) {
    return {
      kind: 'plain',
      done: task.completed_at !== null,
      completedOn: task.completed_at ? dateKeyFromTimestamp(task.completed_at, timeZone) : null,
      scheduledDate: null,
      carriedOver: false,
      progressLabel: null,
      itemsDone,
      itemsTotal,
    };
  }
  // A linked task's own completed_at is ignored: done-ness is derived from the day task.
  const done = isDayTaskCompleteAsOf(dayTask, todayKey, timeZone);
  return {
    kind: dayTask.type === 'yes_no' ? 'scheduled_yes_no' : 'scheduled_typed',
    done,
    completedOn: done ? getDayTaskCompletionDate(dayTask, timeZone) ?? null : null,
    scheduledDate: dayTask.task_date,
    carriedOver: dayTask.task_date < todayKey && !done,
    progressLabel: progressLabel(dayTask),
    itemsDone,
    itemsTotal,
  };
}

/**
 * Open list mirrors the server's reorder open-set: `completed_at` is null AND
 * (no linked day task OR the day task is not complete as of today). Open is sorted by
 * rank ascending; done is newest completion first, limited to the most recent 50.
 */
export function splitListTasks(tasks: ListTask[], todayKey: string, timeZone: string): { open: ListTask[]; done: ListTask[] } {
  const open: ListTask[] = [];
  const done: { task: ListTask; completedOn: string; at: string }[] = [];
  for (const task of tasks) {
    const status = getListTaskStatus(task, todayKey, timeZone);
    const isOpen = task.completed_at === null && (!task.dayTask || !status.done);
    if (isOpen) { open.push(task); continue; }
    const at = task.dayTask ? task.dayTask.completed_at ?? task.dayTask.submitted_at ?? '' : task.completed_at ?? '';
    done.push({ task, completedOn: status.completedOn ?? '', at });
  }
  open.sort((a, b) => a.rank - b.rank);
  done.sort((a, b) => b.completedOn.localeCompare(a.completedOn) || b.at.localeCompare(a.at));
  return { open, done: done.slice(0, DONE_LIMIT).map((entry) => entry.task) };
}

/** How many open tasks Home's card shows. */
export const HOME_TASKS_SHOWN = 5;

/** The tasks Home's card can show: open, and not already in Home's day lists (`shownDayTaskIds`). */
export function homeCardTasks(tasks: ListTask[], shownDayTaskIds: Iterable<string>, todayKey: string, timeZone: string): ListTask[] {
  const onDayList = new Set(shownDayTaskIds);
  return splitListTasks(tasks, todayKey, timeZone).open.filter((task) => !(task.dayTask && onDayList.has(task.dayTask.id)));
}

const cleanQuickAddLine = (line: string) => line.trim().replace(/^(?:[-*]\s+\[[ xX]?\]\s+|[-*]\s+|\d+[.)]\s+)/, '').trim();

export function parseQuickAddLines(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((line) => cleanQuickAddLine(line).slice(0, LINE_MAX))
    .filter(Boolean)
    .slice(0, LINES_MAX);
}

/**
 * For the quick add box, where nothing typed may be lost: the names to add now (at most 500, never
 * cut short), the lines they came from (`taken`), the lines left over (`rest`, as typed), and whether
 * any name is over the 200-character limit.
 */
export function takeQuickAddLines(text: string): { names: string[]; taken: string; rest: string; tooLong: boolean } {
  const lines = text.split(/\r?\n/);
  const names: string[] = [];
  let end = lines.length;
  for (let index = 0; index < lines.length; index++) {
    const name = cleanQuickAddLine(lines[index]);
    if (!name) continue;
    names.push(name);
    if (names.length === LINES_MAX) { end = index + 1; break; }
  }
  return { names, taken: lines.slice(0, end).join('\n'), rest: lines.slice(end).join('\n'), tooLong: names.some((name) => name.length > LINE_MAX) };
}

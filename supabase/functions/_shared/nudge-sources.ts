// Pure done-state + daily "late" nudge sources for the send-reminders Edge Function (Deno).
// NO Supabase client, Deno globals, npm or @/ imports: plain row arrays in, plain values out (unit-tested in Vitest).
// Done rules are ports of the app's isHabitCompletionComplete (src/lib/habits/status.ts), latestDayTaskState
// (src/lib/day-tasks/state.ts) and isDayTaskComplete (src/lib/daily-progress.ts); edge-reminders-sync.test.ts
// asserts they agree, so edit both sides together.

import { firstMissedDateKey } from './lateness.ts';
import {
  addCalendarDays,
  assertDateKey,
  dateKeyFromTimestamp,
  expandBlockOccurrences,
  startOfCalendarWeek,
  type EdgeBlock,
  type EdgeBlockException,
  type EdgeHabit,
  type NudgeCandidate,
  type ReminderOccurrence,
} from './reminders.ts';

/**
 * How far back nudges read history. Misses older than this are not re-read, so the day count caps here:
 * an item undone for longer keeps nudging daily as "Late 60 days" until done, disabled or deleted.
 */
export const NUDGE_LOOKBACK_DAYS = 60;

export interface NudgeTask { id: string; name: string; type: string; target_value: number | null }
export interface NudgeTaskState {
  task_id: string; state_date: string; current_value: number | null; completed_time: string | null;
  completed_at: string | null; updated_at: string;
}
export interface NudgeHabit extends EdgeHabit {
  type: string; tracker_mode: string | null; target_value: number | null;
  schedule_config: EdgeHabit['schedule_config'] & { times?: number };
}
export interface NudgeHabitCompletion {
  habit_id: string; completed_date: string; completed: boolean; value: number | null; completed_time: string | null;
  tracker_response: boolean | null; input_text: string | null; input_image_url: string | null;
}
export interface NudgeSourceInput {
  /** Enabled blocks only. */
  blocks: EdgeBlock[];
  blockExceptions: EdgeBlockException[];
  /** Active, non-private habits only: a block whose habit is absent yields nothing. */
  habits: Map<string, NudgeHabit>;
  tasks: NudgeTask[];
  /** States with state_date <= todayKey. */
  taskStates: NudgeTaskState[];
  /** Completions from the Monday of (todayKey - NUDGE_LOOKBACK_DAYS)'s week through todayKey (weekly quotas need the whole week). */
  habitCompletions: NudgeHabitCompletion[];
  /** False when the task/habit history reads failed: done state is unknown, so nothing is judged done or undone. */
  historyLoaded: boolean;
  todayKey: string;
  timeZone: string;
  /** Local break days (from historyStart): never scheduled; quota targets are break-adjusted. Pass the same set to daysLate. */
  breakDays?: ReadonlySet<string>;
}

/** Port of latestDayTaskState: latest state on/before dateKey, tiebreak updated_at desc. */
export function latestTaskState(taskId: string, states: readonly NudgeTaskState[], dateKey: string): NudgeTaskState | undefined {
  assertDateKey(dateKey);
  return states
    .filter((state) => state.task_id === taskId && state.state_date <= dateKey)
    .sort((a, b) => b.state_date.localeCompare(a.state_date) || b.updated_at.localeCompare(a.updated_at))[0];
}

/** Port of applyDayTaskStateAsOf + isDayTaskComplete. No state = the app's empty snapshot (track 0, nothing completed). */
export function isTaskStateDone(task: Pick<NudgeTask, 'type' | 'target_value'>, state: NudgeTaskState | undefined): boolean {
  if (task.type === 'track') return (state?.current_value ?? 0) >= (task.target_value ?? 1);
  if (task.type === 'time') return Boolean(state?.completed_time);
  return Boolean(state?.completed_at);
}

/** Port of isHabitCompletionComplete. */
export function isHabitEntryDone(
  habit: Pick<NudgeHabit, 'type' | 'tracker_mode' | 'target_value'>,
  completion: NudgeHabitCompletion | undefined,
): boolean {
  if (!completion) return false;
  switch (habit.type) {
    case 'tracker':
      return habit.tracker_mode === 'number'
        ? completion.value !== null && Number.isFinite(completion.value)
        : completion.tracker_response !== null && completion.tracker_response !== undefined;
    case 'count':
      return habit.target_value !== null && (completion.value ?? 0) >= habit.target_value;
    case 'timed':
      return completion.completed || (habit.target_value !== null && (completion.value ?? 0) >= habit.target_value);
    case 'time':
      return completion.completed && Boolean(completion.completed_time);
    case 'input':
      return Boolean(completion.input_text || completion.input_image_url);
    default:
      return completion.completed;
  }
}

/**
 * Port of getWeeklyQuotaProgress (src/lib/habits/schedule-rules.ts) without its display cap: doneCount is the number of
 * distinct dates in dateKey's Monday week, on/after the habit's first local day, whose entry is done (break days included).
 * From the habit's first week on, target = min(quota, week days on/after its first day that are not break days);
 * 0 means a full-break week (skipped). Weeks wholly before the first day keep the plain quota.
 */
export function weeklyQuotaProgress(
  habit: Pick<NudgeHabit, 'id' | 'type' | 'tracker_mode' | 'target_value' | 'schedule_config' | 'created_at'>,
  completions: readonly NudgeHabitCompletion[],
  dateKey: string,
  timeZone: string,
  breakDays?: ReadonlySet<string>,
): { weekStart: string; target: number; doneCount: number } {
  const weekStart = startOfCalendarWeek(dateKey);
  const weekEnd = addCalendarDays(weekStart, 6);
  const createdDate = dateKeyFromTimestamp(habit.created_at, timeZone);
  const quota = Math.max(1, Math.floor(habit.schedule_config.times ?? 1));
  let availableDays = 0;
  for (let day = weekStart; day <= weekEnd; day = addCalendarDays(day, 1)) {
    if (day >= createdDate && !breakDays?.has(day)) availableDays += 1;
  }
  const target = weekEnd < createdDate ? quota : Math.min(quota, availableDays);
  const dates = new Set(completions
    .filter((row) => row.habit_id === habit.id && row.completed_date >= weekStart && row.completed_date <= weekEnd && row.completed_date >= createdDate)
    .filter((row) => isHabitEntryDone(habit, row))
    .map((row) => row.completed_date));
  return { weekStart, target, doneCount: dates.size };
}

/** Done judgement for block occurrences. isDone returns undefined when the item or its history is unknown. */
function doneResolver(input: NudgeSourceInput) {
  const { timeZone, breakDays } = input;
  const tasks = new Map(input.tasks.map((task) => [task.id, task]));
  const taskNames = new Map(input.tasks.map((task) => [task.id, task.name]));
  const completions = new Map(input.habitCompletions.map((row) => [`${row.habit_id}:${row.completed_date}`, row]));
  // Block occurrences ignoring reminder offsets (expandBlockOccurrences drops blocks without reminders; nudges and
  // quota ranks cover every enabled block), with its skip/move/schedule rules reused unchanged.
  const expand = (block: EdgeBlock, rangeStart: string, rangeEnd: string) =>
    expandBlockOccurrences([{ ...block, reminder_offsets: [0] }], input.habits, taskNames, input.blockExceptions, rangeStart, rangeEnd, timeZone);

  // Weekly quota habits are scored per Monday week, not per day: the block's k-th date in a week is done once the
  // week holds at least min(quota, k) done entries, logged on any day.
  const creditedByWeek = new Map<string, Set<string>>();
  const quotaCredited = (block: EdgeBlock, habit: NudgeHabit, dateKey: string) => {
    const weekStart = startOfCalendarWeek(dateKey);
    const cacheKey = `${block.id}:${weekStart}`;
    let credited = creditedByWeek.get(cacheKey);
    if (!credited) {
      const weekEnd = addCalendarDays(weekStart, 6);
      const firstDay = dateKeyFromTimestamp(habit.created_at, timeZone);
      const dates = expand(block, weekStart, weekEnd).map((occurrence) => occurrence.dateKey)
        .filter((date) => date >= weekStart && date <= weekEnd && date >= firstDay && !breakDays?.has(date)).sort();
      const { target, doneCount } = weeklyQuotaProgress(habit, input.habitCompletions, weekStart, timeZone, breakDays);
      credited = new Set(dates.filter((_, index) => doneCount >= Math.min(target, index + 1)));
      creditedByWeek.set(cacheKey, credited);
    }
    return credited.has(dateKey);
  };

  return {
    tasks,
    expand,
    /** Habit: done for that occurrence date (weekly credit for quota habits). Task: done as of today. */
    isDone(block: EdgeBlock, dateKey: string): boolean | undefined {
      if (!input.historyLoaded) return undefined;
      if (block.source_type === 'task') {
        const task = block.task_id ? tasks.get(block.task_id) : undefined;
        // A task is done once, not per date: judge it as of today so a task finished after its block's day
        // (e.g. just past midnight) stops that block's after-start reminder too. dateKey is unused for tasks.
        return task ? isTaskStateDone(task, latestTaskState(task.id, input.taskStates, input.todayKey)) : undefined;
      }
      const habit = block.habit_id ? input.habits.get(block.habit_id) : undefined;
      if (!habit) return undefined;
      if (habit.schedule_type === 'times_per_week') return quotaCredited(block, habit, dateKey);
      return isHabitEntryDone(habit, completions.get(`${habit.id}:${dateKey}`));
    },
  };
}

/** Reminder occurrences for blocks (same rules as expandBlockOccurrences) with isDone set for the after-start skip. */
export function expandBlockOccurrencesWithDone(input: NudgeSourceInput, rangeStart: string, rangeEnd: string): ReminderOccurrence[] {
  const { tasks, isDone } = doneResolver(input);
  const taskNames = new Map([...tasks.values()].map((task) => [task.id, task.name]));
  return input.blocks.flatMap((block) =>
    expandBlockOccurrences([block], input.habits, taskNames, input.blockExceptions, rangeStart, rangeEnd, input.timeZone)
      .map((occurrence): ReminderOccurrence => {
        const done = isDone(block, occurrence.dateKey);
        // Unknown done state is never guessed: drop only the after-start offsets (they exist to chase undone items).
        return done === undefined
          ? { ...occurrence, reminderOffsets: occurrence.reminderOffsets.filter((offset) => offset >= 0) }
          : { ...occurrence, isDone: done };
      }));
}

const earlierTime = (a: string, b: string) => (b.slice(0, 5) < a.slice(0, 5) ? b : a);

/**
 * One candidate per linked item (`habit:<id>` / `task:<id>`) whose current undone run started before today:
 * lateSince is the earliest across the item's blocks, startTime the earliest of their start times (today's
 * occurrence time when a block occurs today, so a moved or re-timed occurrence moves the nudge too).
 */
export function buildNudgeCandidates(input: NudgeSourceInput): NudgeCandidate[] {
  if (!input.historyLoaded) return [];
  const { todayKey, timeZone, breakDays } = input;
  const windowStart = addCalendarDays(todayKey, -NUDGE_LOOKBACK_DAYS);
  const { tasks, expand, isDone } = doneResolver(input);
  const items = new Map<string, NudgeCandidate>();

  for (const block of input.blocks) {
    let itemKey: string;
    let title: string;
    let scheduled: string[];
    let done: Set<string>;
    let scheduleBeforeWindow = false;
    if (block.source_type === 'task') {
      const task = block.task_id ? tasks.get(block.task_id) : undefined;
      if (!task) continue;
      itemKey = `task:${task.id}`;
      title = task.name || 'Task session';
      // A task block occurs once (start_date, or where it was moved). Judged as of today: finished late still stops nudging.
      scheduled = expand(block, block.start_date, block.start_date).map((occurrence) => occurrence.dateKey);
      done = new Set(isDone(block, todayKey) ? scheduled : []);
    } else {
      const habit = block.habit_id ? input.habits.get(block.habit_id) : undefined;
      if (!habit) continue;
      itemKey = `habit:${habit.id}`;
      title = habit.name;
      // Never count days before the habit existed (quota blocks bypass isHabitDueOnDate, so clamp here for every path).
      // Break days are never scheduled (judged on the occurrence's final, moved-to date).
      const firstDay = dateKeyFromTimestamp(habit.created_at, timeZone);
      const inWindow = (dateKey: string) => dateKey >= windowStart && dateKey >= firstDay;
      scheduled = expand(block, windowStart, todayKey).map((occurrence) => occurrence.dateKey)
        .filter((dateKey) => inWindow(dateKey) && !breakDays?.has(dateKey));
      done = new Set(scheduled.filter((dateKey) => isDone(block, dateKey)));
      // An entry done on a break day is done work: it counts as a scheduled, done date and ends an earlier miss run.
      for (const row of input.habitCompletions) {
        const dateKey = row.completed_date;
        if (row.habit_id !== habit.id || !breakDays?.has(dateKey) || !inWindow(dateKey) || dateKey > todayKey || done.has(dateKey) || !isHabitEntryDone(habit, row)) continue;
        scheduled.push(dateKey);
        done.add(dateKey);
      }
      scheduleBeforeWindow = firstDay < windowStart && block.start_date < windowStart;
    }

    let lateSince = firstMissedDateKey(scheduled, done, todayKey);
    if (lateSince !== null) {
      // The run reaches the window's first scheduled date and the schedule predates the window: it began at or
      // before windowStart, so keep N at the cap instead of drifting down for non-daily schedules.
      if (scheduleBeforeWindow && lateSince === [...scheduled].sort()[0]) lateSince = windowStart;
      if (lateSince < windowStart) lateSince = windowStart;
    }
    const startTime = expand(block, todayKey, todayKey)
      .filter((occurrence) => occurrence.dateKey === todayKey)
      .reduce((earliest, occurrence) => earlierTime(earliest, occurrence.startTime ?? earliest), '99:99');
    const blockTime = startTime === '99:99' ? block.start_time : startTime;

    const existing = items.get(itemKey);
    items.set(itemKey, {
      itemKey,
      title,
      startTime: existing ? earlierTime(existing.startTime, blockTime) : blockTime,
      lateSinceDateKey: [existing?.lateSinceDateKey, lateSince].filter((key): key is string => Boolean(key)).sort()[0] ?? null,
    });
  }
  return [...items.values()].filter((candidate) => candidate.lateSinceDateKey !== null);
}

import { addCalendarDays, assertDateKey, dateKeyFromTimestamp, localDayIntervalUtc } from '@/lib/calendar-date';
import { getCarryoverDayTasksAsOf, getTaskAssignmentDateAsOf } from '@/lib/daily-progress';
import { applyDayTaskStateAsOf } from '@/lib/day-tasks/state';
import type { DayTask, DayTaskAssignmentEvent, DayTaskState, Habit, HabitCompletion } from '@/types/database';

export interface CalendarDaySignals {
  assignedTasks: DayTask[];
  carryoverTasks?: DayTask[];
  carryoverCount: number;
  hasJournal: boolean;
  hasReminder: boolean;
}

export interface CalendarRangeData {
  breaks?: import('@/lib/breaks').BreakRecord[];
  plannedHabitIdsByDate?: Record<string, string[]>;
  startDateKey: string;
  endDateKey: string;
  timeZone: string;
  failureThreshold: number;
  habits: Habit[];
  completions: HabitCompletion[];
  signalsByDate: Record<string, CalendarDaySignals>;
  /** The user's break days inside the range (sorted date keys; an array so it crosses the server/client boundary). */
  breakDays?: string[];
}

interface CalendarRangeRows {
  habits: Habit[];
  completions: HabitCompletion[];
  dayTasks: DayTask[];
  dayTaskStates?: DayTaskState[];
  assignmentEvents: DayTaskAssignmentEvent[];
  journalDates: readonly string[];
  reminderDates: readonly string[];
  breakDays?: readonly string[];
}

/**
 * Converts the range loader's batched rows to canonical date-key buckets.
 * Assignment ownership is resolved as of each date so a later move cannot
 * rewrite an earlier calendar denominator.
 */
export function createCalendarRangeData(
  { startDateKey, endDateKey, timeZone, failureThreshold }: Pick<CalendarRangeData, 'startDateKey' | 'endDateKey' | 'timeZone' | 'failureThreshold'>,
  rows: CalendarRangeRows,
): CalendarRangeData {
  assertDateKey(startDateKey);
  assertDateKey(endDateKey);
  const journalDates = new Set(rows.journalDates);
  const reminderDates = new Set(rows.reminderDates);
  const signalsByDate: Record<string, CalendarDaySignals> = {};
  // Grouped once so each day reads only a task's own history.
  const eventsByTask = groupByTaskId(rows.assignmentEvents);
  const statesByTask = rows.dayTaskStates && groupByTaskId(rows.dayTaskStates);

  for (let dateKey = startDateKey; dateKey <= endDateKey; dateKey = addCalendarDays(dateKey, 1)) {
    const resolvedTasks = rows.dayTasks.flatMap((task) => {
      const assignmentDate = getTaskAssignmentDateAsOf(task, eventsByTask.get(task.id) ?? [], dateKey, timeZone)
        ?? (dateKeyFromTimestamp(task.created_at, timeZone) <= dateKey ? task.task_date : undefined);
      return assignmentDate ? [{ ...task, task_date: assignmentDate }] : [];
    });
    const statefulTasks = statesByTask
      ? resolvedTasks.map((task) => applyDayTaskStateAsOf(task, statesByTask.get(task.id) ?? [], dateKey))
      : resolvedTasks;
    const assignedTasks = statefulTasks.filter((task) => task.task_date === dateKey);
    const carryoverTasks = getCarryoverDayTasksAsOf(statefulTasks, dateKey, timeZone);
    signalsByDate[dateKey] = {
      assignedTasks,
      carryoverTasks,
      carryoverCount: carryoverTasks.length,
      hasJournal: journalDates.has(dateKey),
      hasReminder: reminderDates.has(dateKey),
    };
  }

  const breakDays = [...new Set(rows.breakDays ?? [])].filter((day) => day >= startDateKey && day <= endDateKey).sort();
  return { startDateKey, endDateKey, timeZone, failureThreshold, habits: rows.habits, completions: rows.completions, signalsByDate, breakDays };
}

function groupByTaskId<T extends { task_id: string }>(rows: readonly T[]): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const row of rows) {
    const group = groups.get(row.task_id);
    if (group) group.push(row);
    else groups.set(row.task_id, [row]);
  }
  return groups;
}

/** Converts reminder timestamps into profile-local DATE keys for a visible range. */
export function reminderDateKeys(reminderTimestamps: readonly (string | null)[], startDateKey: string, endDateKey: string, timeZone: string): string[] {
  assertDateKey(startDateKey);
  assertDateKey(endDateKey);
  const start = localDayIntervalUtc(startDateKey, timeZone).start;
  const end = localDayIntervalUtc(endDateKey, timeZone).end;
  return reminderTimestamps.flatMap((timestamp) => {
    if (!timestamp || timestamp < start || timestamp >= end) return [];
    return [dateKeyFromTimestamp(timestamp, timeZone)];
  });
}

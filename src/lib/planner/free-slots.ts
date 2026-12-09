import { addCalendarDays } from '@/lib/calendar-date';
import { intervalOf } from '@/lib/planner/conflicts';
import { dayNumber, DAY_MINUTES } from '@/lib/planner/segments';
import { localPartsFromTimestamp, minutesFromTime, timeFromMinutes } from '@/lib/planner/time';
import type { PlannerOccurrence } from '@/types/planner';

const SLOT_STEP_MINUTES = 5;

/** One daily window for every day, as 'HH:MM' (or 'HH:MM:SS'); `end` may be '24:00'. */
export interface PlannerWorkingHours {
  start: string;
  end: string;
}

export const DEFAULT_PLANNER_WORKING_HOURS: PlannerWorkingHours = { start: '07:00', end: '22:00' };

/** A span that is busy although it is not in `items`, e.g. a block already moved earlier in the same pass. May run past midnight. */
export interface PlannerBusySlot {
  dateKey: string;
  startTime: string;
  durationMinutes: number;
}

export interface FreeSlotQuery {
  /** The date to search (findNextFreeSlot) or the block's current date (findTomorrowSlot searches the day after). */
  dateKey: string;
  durationMinutes: number;
  /**
   * Occurrences to treat as busy. Pass the full loaded list (e.g. the week's occurrences): items on other dates are ignored,
   * and an item that starts the day before and runs past midnight is busy in the early morning. For findTomorrowSlot
   * the list must include the next day's items, so a block on the last loaded day needs the following day loaded too.
   */
  items: PlannerOccurrence[];
  /** Leave out the occurrence being moved (occurrenceKey). */
  excludeKey?: string;
  /** Leave out every occurrence of the block being moved (sourceId). */
  excludeSourceId?: string;
  extraBusy?: PlannerBusySlot[];
  workingHours: PlannerWorkingHours;
  now: Date;
  /** The profile time zone: decides which date is today and the current clock time. */
  timeZone: string;
}

export interface TomorrowSlotQuery extends FreeSlotQuery {
  /** The block's current start; kept on the next day when free there. */
  preferredStartTime: string;
}

export interface PlannerFreeSlot {
  dateKey: string;
  startTime: string;
}

interface DayWindow {
  dateKey: string;
  /** Absolute minutes (dayNumber * 1440 + clock minutes). */
  dayStart: number;
  /** Earliest allowed start in clock minutes: working-hours start, or now on today. */
  notBefore: number;
  /** Latest allowed end in clock minutes. */
  end: number;
  busy: Array<{ start: number; end: number }>;
}

/** The searchable window on `dateKey`, or null when nothing can start there (past date, bad input, working time over). */
function dayWindow(query: FreeSlotQuery, dateKey: string): DayWindow | null {
  const { durationMinutes, workingHours } = query;
  if (!Number.isFinite(durationMinutes) || durationMinutes <= 0) return null;
  const workStart = minutesFromTime(workingHours.start);
  const workEnd = minutesFromTime(workingHours.end);
  if (!Number.isFinite(workStart) || !Number.isFinite(workEnd) || workStart < 0 || workEnd > DAY_MINUTES || workEnd <= workStart) return null;

  const today = localPartsFromTimestamp(query.now.toISOString(), query.timeZone);
  if (dateKey < today.dateKey) return null;
  let notBefore = workStart;
  if (dateKey === today.dateKey) {
    const startedMinute = query.now.getTime() % 60_000 === 0 ? 0 : 1;
    notBefore = Math.max(workStart, minutesFromTime(today.time) + startedMinute);
  }
  if (notBefore + durationMinutes > workEnd) return null;

  const busy = [
    ...query.items
      .filter((item) => item.occurrenceKey !== query.excludeKey && (query.excludeSourceId === undefined || item.sourceId !== query.excludeSourceId))
      .map((item) => intervalOf(item)),
    ...(query.extraBusy ?? []).map((slot) => intervalOf({ ...slot, kind: 'task' })),
  ].flatMap((interval) => (interval ? [{ start: interval.start, end: interval.end }] : []));
  return { dateKey, dayStart: dayNumber(dateKey) * DAY_MINUTES, notBefore, end: workEnd, busy };
}

/** Whether a block starting at `start` (clock minutes) fits the window without overlapping anything busy. Touching is free. */
function isFree(window: DayWindow, start: number, durationMinutes: number) {
  if (start < window.notBefore || start + durationMinutes > window.end) return false;
  const absoluteStart = window.dayStart + start;
  const absoluteEnd = absoluteStart + durationMinutes;
  return window.busy.every((interval) => interval.end <= absoluteStart || interval.start >= absoluteEnd);
}

function earliestIn(window: DayWindow, durationMinutes: number): PlannerFreeSlot | null {
  const first = Math.ceil(window.notBefore / SLOT_STEP_MINUTES) * SLOT_STEP_MINUTES;
  for (let start = first; start + durationMinutes <= window.end; start += SLOT_STEP_MINUTES) {
    if (isFree(window, start, durationMinutes)) return { dateKey: window.dateKey, startTime: timeFromMinutes(start) };
  }
  return null;
}

/**
 * The earliest free start on `dateKey`: on a 5-minute mark, inside working hours, not before now (today only, rounded up
 * to the next 5-minute mark), overlapping no timed item. Note reminders and all-day items never block (same rule as
 * findPlannerConflicts). Returns null when the date is past or no gap of the full duration exists.
 */
export function findNextFreeSlot(query: FreeSlotQuery): PlannerFreeSlot | null {
  const window = dayWindow(query, query.dateKey);
  return window ? earliestIn(window, query.durationMinutes) : null;
}

/**
 * The day after `dateKey`: `preferredStartTime` kept as is when it is free there (inside working hours, not past, no
 * overlap), otherwise that day's earliest free slot (findNextFreeSlot rules). Null when the next day has no free slot.
 */
export function findTomorrowSlot(query: TomorrowSlotQuery): PlannerFreeSlot | null {
  const window = dayWindow(query, addCalendarDays(query.dateKey, 1));
  if (!window) return null;
  const preferred = minutesFromTime(query.preferredStartTime);
  if (Number.isFinite(preferred) && isFree(window, preferred, query.durationMinutes)) {
    return { dateKey: window.dateKey, startTime: timeFromMinutes(preferred) };
  }
  return earliestIn(window, query.durationMinutes);
}

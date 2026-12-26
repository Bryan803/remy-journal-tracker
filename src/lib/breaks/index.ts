import { addCalendarDays, assertDateKey, calendarDaysBetween, formatCalendarDateKey } from '@/lib/calendar-date';
import { daysLate } from '@/lib/lateness';

interface BreakRange { id?: string; start_date: string; end_date: string }
export interface BreakInput { startDate: string; endDate: string; label?: string | null }
export interface ValidBreak { start_date: string; end_date: string; label: string | null }

export const MAX_BREAK_DAYS = 366;
export const MAX_BREAK_LABEL = 80;

/** Date keys (YYYY-MM-DD) that fall inside both a break and [rangeStart, rangeEnd]. */
export function breakDaySet(breaks: readonly BreakRange[], rangeStart: string, rangeEnd: string): Set<string> {
  const days = new Set<string>();
  for (const item of breaks) {
    const start = item.start_date > rangeStart ? item.start_date : rangeStart;
    const end = item.end_date < rangeEnd ? item.end_date : rangeEnd;
    for (let day = start; day <= end; day = addCalendarDays(day, 1)) days.add(day);
  }
  return days;
}

/**
 * Late-badge days for something due on `dueDateKey`, judged as of `asOfDateKey`: break days in between never count,
 * and nothing reads as late while the as-of day is itself a break day (lateness is paused while away).
 */
export function breakAwareDaysLate(dueDateKey: string, asOfDateKey: string, breakDays?: ReadonlySet<string>): number {
  if (breakDays?.has(asOfDateKey)) return 0;
  return daysLate(dueDateKey, asOfDateKey, breakDays);
}

export function activeBreak<T extends BreakRange>(breaks: readonly T[], todayKey: string): T | null {
  return breaks.find((item) => item.start_date <= todayKey && todayKey <= item.end_date) ?? null;
}

export function overlapsExisting(candidate: Pick<BreakRange, 'start_date' | 'end_date'>, breaks: readonly BreakRange[], ignoreId?: string): boolean {
  return breaks.some((item) => item.id !== ignoreId && item.start_date <= candidate.end_date && candidate.start_date <= item.end_date);
}

/** Throws a user-facing Error on invalid input. */
export function validateBreakInput(input: BreakInput): ValidBreak {
  try {
    assertDateKey(input.startDate);
    assertDateKey(input.endDate);
  } catch {
    throw new Error('Choose valid start and end dates.');
  }
  const span = calendarDaysBetween(input.startDate, input.endDate);
  if (span < 0) throw new Error('The end date must be on or after the start date.');
  if (span + 1 > MAX_BREAK_DAYS) throw new Error(`A break can last at most ${MAX_BREAK_DAYS} days.`);
  const label = input.label?.trim() || null;
  if (label && label.length > MAX_BREAK_LABEL) throw new Error(`Labels can be at most ${MAX_BREAK_LABEL} characters.`);
  return { start_date: input.startDate, end_date: input.endDate, label };
}

export interface BreakRecord extends BreakRange { id: string; label: string | null }

/**
 * One owner-scoped write. `checkOverlap` is set only when the write adds days that were not on break before;
 * `ignoreIds` lists rows that the same plan absorbs (a merge skips the overlap check against the break it deletes).
 */
export type BreakDayOp =
  | { type: 'insert'; values: ValidBreak; checkOverlap: boolean }
  | { type: 'update'; id: string; values: ValidBreak; checkOverlap: boolean; ignoreIds: string[] }
  | { type: 'delete'; id: string };

/** Ordered writes for marking or unmarking one day, plus a human summary of the outcome. */
export interface BreakDayPlan { ops: BreakDayOp[]; changed: boolean; summary: string }

const shortDay = (dateKey: string) => formatCalendarDateKey(dateKey, { month: 'short', day: 'numeric' }, 'en-US');
const describeRange = (start: string, end: string) => (start === end ? shortDay(start) : `${shortDay(start)} – ${shortDay(end)}`);
const rangeDays = (start: string, end: string) => calendarDaysBetween(start, end) + 1;

/** Returns `dateKey` as a valid YYYY-MM-DD key or throws a user-facing Error (accepts unknown client input). */
export function validateBreakDay(dateKey: unknown): string {
  try {
    if (typeof dateKey !== 'string') throw new Error();
    assertDateKey(dateKey);
    return dateKey;
  } catch {
    throw new Error('Choose a valid date.');
  }
}

function plan(ops: BreakDayOp[], summary: string): BreakDayPlan {
  return { ops, changed: ops.length > 0, summary };
}

/**
 * Plans putting `day` on break, given the user's non-overlapping breaks around it (day−1..day+1 is enough).
 * Extends an adjacent break, merges two, or creates a 1-day break; any range over MAX_BREAK_DAYS falls back to a
 * separate 1-day break. Already on break: no ops.
 */
export function planMarkDay(breaks: readonly BreakRecord[], day: string): BreakDayPlan {
  validateBreakDay(day);
  if (activeBreak(breaks, day)) return plan([], `${shortDay(day)} is already a break day`);
  const before = breaks.find((item) => item.end_date === addCalendarDays(day, -1));
  const after = breaks.find((item) => item.start_date === addCalendarDays(day, 1));
  const start = before?.start_date ?? day;
  const end = after?.end_date ?? day;
  if ((before || after) && rangeDays(start, end) <= MAX_BREAK_DAYS) {
    const target = (before ?? after)!;
    const label = before && after ? before.label ?? after.label : target.label;
    const update: BreakDayOp = { type: 'update', id: target.id, values: { start_date: start, end_date: end, label }, checkOverlap: true, ignoreIds: before && after ? [after.id] : [] };
    const ops: BreakDayOp[] = before && after ? [update, { type: 'delete', id: after.id }] : [update];
    return plan(ops, `Break now ${describeRange(start, end)}`);
  }
  const insert: BreakDayOp = { type: 'insert', values: { start_date: day, end_date: day, label: null }, checkOverlap: true };
  const capped = before || after ? ` (a separate break, since one break can last at most ${MAX_BREAK_DAYS} days)` : '';
  return plan([insert], `Break now ${shortDay(day)}${capped}`);
}

/**
 * Plans taking `day` off break: deletes a 1-day break, trims a first or last day, or splits the break around a
 * middle day (insert the tail with the same label first, then shorten). When saved breaks overlap on the day, one
 * keeps the days before, one the days after, and the rest are deleted. Every step leaves all other days covered, so
 * stopping halfway never loses any. Not on break: no ops.
 */
export function planUnmarkDay(breaks: readonly BreakRecord[], day: string): BreakDayPlan {
  validateBreakDay(day);
  const covering = breaks.filter((item) => item.start_date <= day && day <= item.end_date);
  if (covering.length === 0) return plan([], `${shortDay(day)} is not a break day`);
  const first = covering.reduce((best, item) => (item.start_date < best.start_date ? item : best));
  // On a tie prefer another row than `first`, so it can become the tail without an insert.
  const last = covering.reduce((best, item) => (item.end_date > best.end_date || (item.end_date === best.end_date && best.id === first.id) ? item : best));
  const head = first.start_date < day ? { start_date: first.start_date, end_date: addCalendarDays(day, -1), label: first.label } : null;
  const tail = last.end_date > day ? { start_date: addCalendarDays(day, 1), end_date: last.end_date, label: last.label } : null;
  const shorten = (id: string, values: ValidBreak): BreakDayOp => ({ type: 'update', id, values, checkOverlap: false, ignoreIds: [] });
  const ops: BreakDayOp[] = [];
  const kept = new Set<string>();
  if (tail && !(head && last.id === first.id)) {
    ops.push(shorten(last.id, tail));
    kept.add(last.id);
  } else if (tail && !breaks.some((item) => item.start_date === tail.start_date && item.end_date >= tail.end_date)) {
    ops.push({ type: 'insert', values: tail, checkOverlap: false });
  }
  if (head) {
    ops.push(shorten(first.id, head));
    kept.add(first.id);
  }
  for (const item of covering) if (!kept.has(item.id)) ops.push({ type: 'delete', id: item.id });
  const left = [head, tail].flatMap((range) => (range ? [describeRange(range.start_date, range.end_date)] : []));
  return plan(ops, left.length ? `Break now ${left.join(' and ')}` : `${shortDay(day)} is no longer a break day`);
}

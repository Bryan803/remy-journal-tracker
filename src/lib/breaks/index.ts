import { addCalendarDays, assertDateKey, calendarDaysBetween } from '@/lib/calendar-date';
import { daysLate } from '@/lib/lateness';

export interface BreakRange { id?: string; start_date: string; end_date: string }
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

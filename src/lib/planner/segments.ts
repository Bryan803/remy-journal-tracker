import { minutesFromTime } from '@/lib/planner/time';
import type { PlannerOccurrence } from '@/types/planner';

export const DAY_MINUTES = 1440;

export interface PlannerDaySegment {
  /** Minutes after midnight on the rendered day. */
  start: number;
  /** Minutes of the item that fall on the rendered day. */
  duration: number;
}

/** Days from the Unix epoch to a YYYY-MM-DD key, ignoring time zones. */
export function dayNumber(dateKey: string) {
  return Math.round(Date.parse(`${dateKey}T00:00:00Z`) / 86_400_000);
}

/**
 * The part of a timed item drawn on `dateKey`: an overnight item yields one segment per day it touches.
 * Returns null for all-day items, zero-length items and days the item does not reach.
 */
export function segmentForDate(item: PlannerOccurrence, dateKey: string): PlannerDaySegment | null {
  if (item.isAllDay || item.dateKey > dateKey || item.endDateKey < dateKey) return null;
  const originalStart = minutesFromTime(item.startTime ?? '00:00');
  const start = item.dateKey === dateKey ? originalStart : 0;
  const dayOffset = dayNumber(dateKey) - dayNumber(item.dateKey);
  const end = Math.min(DAY_MINUTES, originalStart + (item.durationMinutes ?? 0) - dayOffset * DAY_MINUTES);
  return end > start ? { start, duration: end - start } : null;
}

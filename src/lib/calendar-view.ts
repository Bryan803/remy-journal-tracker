import {
  addCalendarDays,
  addCalendarMonths,
  assertDateKey,
  endOfCalendarMonth,
  startOfCalendarMonth,
  startOfCalendarWeek,
} from '@/lib/calendar-date';

export type CalendarView = 'month' | 'week' | 'day';

/** Safely reduces URL state to the calendar's canonical date-key contract. */
export function parseCalendarUrlState(viewValue: string | null | undefined, dateValue: string | null | undefined, todayKey: string): { view: CalendarView; dateKey: string } {
  const view = viewValue === 'week' || viewValue === 'day' ? viewValue : 'month';
  try {
    if (dateValue) assertDateKey(dateValue);
    return { view, dateKey: dateValue ?? todayKey };
  } catch {
    return { view, dateKey: todayKey };
  }
}

/** Exact Monday-to-Sunday grid range rendered by the month view. */
export function getCalendarVisibleRange(dateKey: string, view: CalendarView): { startDateKey: string; endDateKey: string } {
  assertDateKey(dateKey);
  if (view === 'month') {
    const startDateKey = startOfCalendarWeek(startOfCalendarMonth(dateKey));
    const monthEnd = endOfCalendarMonth(dateKey);
    const weekEnd = addCalendarDays(startOfCalendarWeek(monthEnd), 6);
    return { startDateKey, endDateKey: weekEnd };
  }
  if (view === 'week') {
    const startDateKey = startOfCalendarWeek(dateKey);
    return { startDateKey, endDateKey: addCalendarDays(startDateKey, 6) };
  }
  return { startDateKey: dateKey, endDateKey: dateKey };
}

export function getCalendarDays(dateKey: string, view: CalendarView): string[] {
  if (view === 'day') return [dateKey];
  const startDateKey = startOfCalendarWeek(dateKey);
  return Array.from({ length: 7 }, (_, index) => addCalendarDays(startDateKey, index));
}

export function stepCalendarDate(dateKey: string, view: CalendarView, direction: -1 | 1): string {
  return view === 'month'
    ? addCalendarMonths(dateKey, direction)
    : addCalendarDays(dateKey, direction * (view === 'week' ? 7 : 1));
}

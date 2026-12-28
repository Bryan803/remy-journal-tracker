import type { CalendarRangeData } from '@/lib/calendar-range';

export async function loadCalendarRange(start: string, end: string): Promise<CalendarRangeData> {
  const response = await fetch(`/api/calendar/range?${new URLSearchParams({ start, end })}`, { cache: 'no-store', credentials: 'same-origin' });
  if (!response.ok) throw new Error('Could not load calendar.');
  return response.json();
}

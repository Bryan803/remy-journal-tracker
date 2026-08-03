import { describe, expect, it } from 'vitest';
import { getCalendarDayStatus } from '@/components/calendar/HabitCalendar';

describe('calendar day status', () => {
  it('marks past days below 65 percent red', () => {
    expect(getCalendarDayStatus(0, false)).toBe('low');
    expect(getCalendarDayStatus(64.99, false)).toBe('low');
  });

  it('keeps 65–99 percent in progress and 100 percent complete', () => {
    expect(getCalendarDayStatus(65, false)).toBe('progress');
    expect(getCalendarDayStatus(99, false)).toBe('progress');
    expect(getCalendarDayStatus(100, false)).toBe('complete');
  });

  it('does not color rest or future days as failures', () => {
    expect(getCalendarDayStatus(null, false)).toBe('rest');
    expect(getCalendarDayStatus(0, true)).toBe('future');
  });
});

import { describe, expect, it } from 'vitest';
import { getCalendarDayStatus, getCalendarDays, getCalendarVisibleRange, parseCalendarUrlState, stepCalendarDate } from '@/components/calendar/HabitCalendar';
import { calculateCompletionPercentage } from '@/lib/habits/scheduling';
import type { Habit } from '@/types/database';

describe('calendar day status', () => {
  it('marks past days below 65 percent red', () => {
    expect(getCalendarDayStatus(0, false)).toBe('low');
    expect(getCalendarDayStatus(64.99, false)).toBe('low');
  });

  it('keeps 65–99 percent in progress and 100 percent complete', () => {
    expect(getCalendarDayStatus(65, false)).toBe('progress');
    expect(getCalendarDayStatus((5 / 7) * 100, false)).toBe('progress');
    expect(getCalendarDayStatus(99, false)).toBe('progress');
    expect(getCalendarDayStatus(100, false)).toBe('complete');
  });

  it('does not color rest or future days as failures', () => {
    expect(getCalendarDayStatus(null, false)).toBe('rest');
    expect(getCalendarDayStatus(0, true)).toBe('future');
  });

  it('keeps an unfinished current day in progress even below 65 percent', () => {
    expect(getCalendarDayStatus(0, false, true)).toBe('progress');
    expect(getCalendarDayStatus(25, false, true)).toBe('progress');
    expect(getCalendarDayStatus(100, false, true)).toBe('complete');
  });

  it('uses the user threshold for historical days', () => {
    expect(getCalendarDayStatus(71, false, false, 75)).toBe('low');
    expect(getCalendarDayStatus(75, false, false, 75)).toBe('progress');
    expect(getCalendarDayStatus(40, false, true, 75)).toBe('progress');
  });
});

describe('calendar progress timezone contract', () => {
  it('uses the supplied profile timezone when evaluating a habit created near UTC midnight', () => {
    const habit: Habit = { id: 'late', user_id: 'user', category_id: null, name: 'Late habit', description: null, type: 'yes_no', target_value: null, target_unit: null, schedule_type: 'daily', schedule_config: {}, is_active: true, carry_over: false, created_at: '2026-08-02T18:00:00.000Z', updated_at: '' };
    expect(calculateCompletionPercentage([habit], [], '2026-08-02', 'Asia/Bangkok')).toBeNull();
    expect(calculateCompletionPercentage([habit], [], '2026-08-03', 'Asia/Bangkok')).toBe(0);
    expect(calculateCompletionPercentage([habit], [], '2026-08-02', 'America/Los_Angeles')).toBe(0);
  });
});

describe('calendar URL state and navigation', () => {
  it('defaults invalid or omitted query state without leaving an invalid date in use', () => {
    expect(parseCalendarUrlState(null, null, '2026-08-03')).toEqual({ view: 'month', dateKey: '2026-08-03' });
    expect(parseCalendarUrlState('week', '2026-08-09', '2026-08-03')).toEqual({ view: 'week', dateKey: '2026-08-09' });
    expect(parseCalendarUrlState('agenda', 'not-a-date', '2026-08-03')).toEqual({ view: 'month', dateKey: '2026-08-03' });
  });

  it('uses view-specific visible ranges and navigation units', () => {
    expect(getCalendarVisibleRange('2026-08-19', 'month')).toEqual({ startDateKey: '2026-07-27', endDateKey: '2026-09-06' });
    expect(getCalendarVisibleRange('2026-08-19', 'week')).toEqual({ startDateKey: '2026-08-17', endDateKey: '2026-08-23' });
    // Day view loads its whole Monday week so weekly targets see the week's other break days and completions.
    expect(getCalendarVisibleRange('2026-08-19', 'day')).toEqual({ startDateKey: '2026-08-17', endDateKey: '2026-08-23' });
    expect(getCalendarVisibleRange('2026-08-23', 'day')).toEqual({ startDateKey: '2026-08-17', endDateKey: '2026-08-23' });
    expect(stepCalendarDate('2026-01-31', 'month', 1)).toBe('2026-02-28');
    expect(stepCalendarDate('2026-08-19', 'week', -1)).toBe('2026-08-12');
    expect(stepCalendarDate('2026-08-19', 'day', 1)).toBe('2026-08-20');
  });

  it('uses ISO week boundaries for a readable seven-day week', () => {
    expect(getCalendarDays('2026-08-23', 'week')).toEqual(['2026-08-17', '2026-08-18', '2026-08-19', '2026-08-20', '2026-08-21', '2026-08-22', '2026-08-23']);
    expect(getCalendarDays('2026-08-23', 'day')).toEqual(['2026-08-23']);
  });
});

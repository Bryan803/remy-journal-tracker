import { describe, expect, it } from 'vitest';
import { getCalendarDayStatus } from '@/components/calendar/HabitCalendar';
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
    const habit: Habit = { id: 'late', user_id: 'user', category_id: null, name: 'Late habit', description: null, type: 'yes_no', target_value: null, target_unit: null, schedule_type: 'daily', schedule_config: {}, is_active: true, created_at: '2026-08-02T18:00:00.000Z', updated_at: '' };
    expect(calculateCompletionPercentage([habit], [], '2026-08-02', 'Asia/Bangkok')).toBeNull();
    expect(calculateCompletionPercentage([habit], [], '2026-08-03', 'Asia/Bangkok')).toBe(0);
    expect(calculateCompletionPercentage([habit], [], '2026-08-02', 'America/Los_Angeles')).toBe(0);
  });
});

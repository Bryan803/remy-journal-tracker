import { describe, expect, it } from 'vitest';
import { getCompletionTimeInsights } from '@/lib/stats';
import type { Habit, HabitCompletion } from '@/types/database';

const habits: Habit[] = [{ id: 'wake', user_id: 'user', category_id: null, name: 'Wake up', description: null, type: 'yes_no', target_value: null, target_unit: null, schedule_type: 'daily', schedule_config: {}, is_active: true, carry_over: false, created_at: '', updated_at: '' }];
const completion = (time: string): HabitCompletion => ({ id: time, habit_id: 'wake', completed_date: '2026-08-02', completed: true, value: null, input_text: null, input_image_url: null, completed_late: false, created_at: time, submitted_at: time, completed_at: time });
const localTime = (hours: number, minutes: number) => new Date(2026, 7, 2, hours, minutes).toISOString();

describe('completion time insights', () => {
  it('summarizes actual habit-completion times', () => {
    const insights = getCompletionTimeInsights(habits, [completion(localTime(6, 30)), completion(localTime(7, 30))], 5, Intl.DateTimeFormat().resolvedOptions().timeZone);
    expect(insights).toEqual([expect.objectContaining({ habitId: 'wake', samples: 2, medianMinutes: 420, earliestMinutes: 390, latestMinutes: 450 })]);
  });

  it('uses the profile timezone instead of the server timezone', () => {
    const timestamp = '2026-08-01T23:30:00.000Z';
    const insights = getCompletionTimeInsights(habits, [completion(timestamp)], 5, 'Asia/Bangkok');
    expect(insights[0]).toMatchObject({ medianMinutes: 390, earliestMinutes: 390, latestMinutes: 390 });
  });

  it('prefers a recorded clock time for time habits', () => {
    const savedLater = { ...completion('2026-08-02T14:00:00.000Z'), completed_time: '06:30:00' };
    const insights = getCompletionTimeInsights(habits, [savedLater], 5, 'UTC');
    expect(insights[0]).toMatchObject({ medianMinutes: 390, earliestMinutes: 390, latestMinutes: 390 });
  });

  it('ignores incomplete records', () => {
    const incomplete = { ...completion(localTime(8, 0)), completed: false };
    expect(getCompletionTimeInsights(habits, [incomplete])).toEqual([]);
  });

  it('uses the median so one late outlier does not distort the typical time', () => {
    const insights = getCompletionTimeInsights(habits, [completion(localTime(6, 30)), completion(localTime(6, 45)), completion(localTime(15, 30))], 5, Intl.DateTimeFormat().resolvedOptions().timeZone);
    expect(insights[0]).toMatchObject({ medianMinutes: 405 });
  });

  it('shows the time from the most recent completed day', () => {
    const augustThird = {
      ...completion('2026-08-03T16:00:00.000Z'),
      completed_date: '2026-08-03',
      completed_time: '23:00:00',
    };
    const augustFourth = {
      ...completion('2026-08-04T00:30:00.000Z'),
      completed_date: '2026-08-04',
      completed_time: '06:30:00',
    };

    const insights = getCompletionTimeInsights(
      habits,
      [augustThird, augustFourth],
      5,
      'UTC'
    );

    expect(insights[0]).toMatchObject({
      lastCompletedDate: '2026-08-04',
      lastCompletedMinutes: 390,
    });
  });

  it('compares clock-time habits with their target', () => {
    const clockHabit = {
      ...habits[0],
      type: 'time' as const,
      target_time: '07:00:00',
    };
    const insights = getCompletionTimeInsights(
      [clockHabit],
      [
        { ...completion('2026-08-01T00:00:00Z'), completed_date: '2026-08-01', completed_time: '06:30:00' },
        { ...completion('2026-08-02T00:00:00Z'), completed_date: '2026-08-02', completed_time: '07:00:00' },
        { ...completion('2026-08-03T00:00:00Z'), completed_date: '2026-08-03', completed_time: '07:30:00' },
      ]
    );

    expect(insights[0]).toMatchObject({
      targetMinutes: 420,
      medianMinutes: 420,
      medianDeltaMinutes: 0,
      onTimeRate: 67,
    });
  });
});

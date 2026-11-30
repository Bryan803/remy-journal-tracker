import { describe, expect, it } from 'vitest';
import { streakChipsAsOf } from '@/lib/habits/streak-chips';
import type { Habit, HabitCompletion } from '@/types/database';

// Saturday: two days left in the week.
const TODAY = '2026-11-28';
const weekly: Habit = { id: 'gym', user_id: 'u', category_id: null, name: 'Gym', description: null, type: 'yes_no', target_value: null, target_unit: null, schedule_type: 'times_per_week', schedule_config: { times: 3 }, is_active: true, carry_over: false, created_at: '2026-11-01T00:00:00Z', updated_at: '' };
const done = (date: string): HabitCompletion => ({ id: date, habit_id: 'gym', completed_date: date, completed: true, value: null, input_text: null, input_image_url: null, completed_late: false, created_at: '' });
const twoMetWeeks = ['2026-11-10', '2026-11-11', '2026-11-12', '2026-11-17', '2026-11-18', '2026-11-19'].map(done);

describe('streakChipsAsOf', () => {
  it('gives a weekly habit its met-week streak', () => {
    expect(streakChipsAsOf([weekly], [...twoMetWeeks, done('2026-11-24'), done('2026-11-25')], TODAY, 'UTC')).toEqual({ gym: { count: 2, unit: 'week', capped: false } });
  });

  it('shows no chip for a late habit even when the weekly streak is above 0', () => {
    // This week can no longer reach 3 (two days left, none done): late, while the two met weeks still count.
    expect(streakChipsAsOf([weekly], twoMetWeeks, TODAY, 'UTC')).toEqual({});
  });
});

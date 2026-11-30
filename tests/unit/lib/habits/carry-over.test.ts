import { describe, expect, it } from 'vitest';
import { getCarriedMiss, getCarryOverDateKey } from '@/lib/habits/carry-over';
import { HABIT_LATENESS_LOOKBACK_DAYS } from '@/lib/habits/lateness';
import type { Habit, HabitCompletion } from '@/types/database';

// 2026-08-24 is a Monday; 2026-08-26 a Wednesday; 2026-08-31 the next Monday.
const MON = '2026-08-24';
const WED = '2026-08-26';
const habit = (overrides: Partial<Habit> = {}): Habit => ({
  id: 'h', user_id: 'user', category_id: null, name: 'Gym', description: null, type: 'yes_no',
  target_value: null, target_unit: null, schedule_type: 'specific_days', schedule_config: { days: [1] },
  is_active: true, carry_over: true, created_at: '2026-08-01T12:00:00Z', updated_at: '', ...overrides,
});
const entry = (date: string, overrides: Partial<HabitCompletion> = {}): HabitCompletion => ({
  id: `c-${date}`, habit_id: 'h', completed_date: date, completed: true, value: null,
  input_text: null, input_image_url: null, completed_late: false, created_at: '', ...overrides,
});

describe('getCarriedMiss', () => {
  it('carries a missed Monday to Wednesday', () => {
    expect(getCarriedMiss(habit(), [], WED, 'UTC')).toEqual({ missedDateKey: MON });
  });
  it('returns null on the next scheduled day', () => {
    expect(getCarriedMiss(habit(), [], '2026-08-31', 'UTC')).toBeNull();
  });
  it('returns null when M is a break day, without reaching further back', () => {
    expect(getCarriedMiss(habit(), [], WED, 'UTC', new Set([MON]))).toBeNull();
  });
  it('returns null when today is a break day', () => {
    expect(getCarriedMiss(habit(), [], WED, 'UTC', new Set([WED]))).toBeNull();
  });
  it('returns null when the flag is off', () => {
    expect(getCarriedMiss(habit({ carry_over: false }), [], WED, 'UTC')).toBeNull();
  });
  it.each([['daily', {}], ['times_per_week', { times: 3 }]] as const)('returns null for a %s habit even with the flag', (schedule_type, schedule_config) => {
    expect(getCarriedMiss(habit({ schedule_type, schedule_config }), [], WED, 'UTC')).toBeNull();
  });
  it('never carries a miss from before the habit was created', () => {
    expect(getCarriedMiss(habit({ created_at: '2026-08-25T08:00:00Z' }), [], WED, 'UTC')).toBeNull();
    // Created on M itself (local day) still counts.
    expect(getCarriedMiss(habit({ created_at: '2026-08-24T20:00:00Z' }), [], WED, 'UTC')).toEqual({ missedDateKey: MON });
  });
  it('returns null once M has a done entry (on time or late), using the product done rule', () => {
    expect(getCarriedMiss(habit(), [entry(MON)], WED, 'UTC')).toBeNull();
    expect(getCarriedMiss(habit(), [entry(MON, { completed_late: true })], WED, 'UTC')).toBeNull();
    const count = habit({ type: 'count', target_value: 3 });
    expect(getCarriedMiss(count, [entry(MON, { value: 2 })], WED, 'UTC')).toEqual({ missedDateKey: MON });
    expect(getCarriedMiss(habit(), [entry(MON, { habit_id: 'other' })], WED, 'UTC')).toEqual({ missedDateKey: MON });
  });
  it('only offers the single latest miss', () => {
    const twice = habit({ schedule_type: 'specific_days', schedule_config: { days: [1, 2] } });
    expect(getCarriedMiss(twice, [], WED, 'UTC')).toEqual({ missedDateKey: '2026-08-25' });
    // Latest scheduled day done: nothing is carried, even though Monday was missed.
    expect(getCarriedMiss(twice, [entry('2026-08-25')], WED, 'UTC')).toBeNull();
  });
  it('supports every_x_days', () => {
    const every = habit({ schedule_type: 'every_x_days', schedule_config: { interval: 3, start_date: '2026-08-01' } });
    // Due 08-22, 08-25, 08-28.
    expect(getCarriedMiss(every, [], '2026-08-27', 'UTC')).toEqual({ missedDateKey: '2026-08-25' });
    expect(getCarriedMiss(every, [], '2026-08-28', 'UTC')).toBeNull();
  });
  it('uses the habit time zone for the creation day', () => {
    // 2026-08-24T20:00Z is already 2026-08-25 in Tokyo, so Monday predates the habit there.
    expect(getCarriedMiss(habit({ created_at: '2026-08-24T20:00:00Z' }), [], WED, 'Asia/Tokyo')).toBeNull();
  });
  it('searches back at most the lateness lookback', () => {
    const every = habit({ schedule_type: 'every_x_days', schedule_config: { interval: 90, start_date: '2026-01-01' }, created_at: '2025-12-01T00:00:00Z' });
    // Due 2026-01-01 and 2026-04-01: the latter is more than 60 days before 2026-06-10.
    expect(HABIT_LATENESS_LOOKBACK_DAYS).toBe(60);
    expect(getCarryOverDateKey(every, '2026-05-31', 'UTC')).toBe('2026-04-01');
    expect(getCarryOverDateKey(every, '2026-06-10', 'UTC')).toBeNull();
  });
});

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { calculateHabitStats, calculateStreak, currentOnTimeStreak, isOnTimeDone } from '@/lib/stats/calculations';
import { habitDaysLate } from '@/lib/habits/lateness';
import type { Habit, HabitCompletion } from '@/types/database';

// 2026-08-24 is a Monday; 2026-08-26 a Wednesday.
const habit = (overrides: Partial<Habit> = {}): Habit => ({
  id: 'h', user_id: 'user', category_id: null, name: 'Read', description: null, type: 'yes_no',
  target_value: null, target_unit: null, schedule_type: 'daily', schedule_config: {},
  is_active: true, carry_over: false, created_at: '2026-08-01T12:00:00Z', updated_at: '', ...overrides,
});
const done = (date: string, overrides: Partial<HabitCompletion> = {}): HabitCompletion => ({
  id: `c-${date}`, habit_id: 'h', completed_date: date, completed: true, value: null,
  input_text: null, input_image_url: null, completed_late: false, created_at: '', ...overrides,
});
const days = (start: string, end: string) => { const out: string[] = []; for (let d = start; d <= end; d = new Date(Date.parse(`${d}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10)) out.push(d); return out; };
const WINDOW = '2026-08-01';

beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-11-30T12:00:00Z')); });
afterEach(() => { vi.useRealTimers(); });

describe('isOnTimeDone', () => {
  it('is complete and not late', () => {
    expect(isOnTimeDone(habit(), done('2026-08-24'))).toBe(true);
    expect(isOnTimeDone(habit(), done('2026-08-24', { completed_late: true }))).toBe(false);
    expect(isOnTimeDone(habit(), done('2026-08-24', { completed: false }))).toBe(false);
    expect(isOnTimeDone(habit(), null)).toBe(false);
  });
});

describe('calculateStreak with late entries', () => {
  it('a late entry breaks the streak but still counts toward the completion rate', () => {
    const specific = habit({ schedule_type: 'specific_days', schedule_config: { days: [1, 3] }, carry_over: true });
    // Mon 08-17, Wed 08-19 on time; Mon 08-24 done late; Wed 08-26 on time.
    const rows = [done('2026-08-17'), done('2026-08-19'), done('2026-08-24', { completed_late: true }), done('2026-08-26')];
    expect(calculateStreak(specific, rows, '2026-08-26', 'UTC')).toEqual({ current: 1, longest: 2 });
    expect(calculateStreak(specific, rows.map((row) => ({ ...row, completed_late: false })), '2026-08-26', 'UTC')).toEqual({ current: 4, longest: 4 });
    const stats = calculateHabitStats(specific, rows, '2026-08-17', '2026-08-26', 'UTC');
    expect(stats).toMatchObject({ totalScheduled: 4, totalCompleted: 4, completionRate: 100, currentStreak: 1, longestStreak: 2 });
  });
  it('today still undone does not break the Statistics streak (same rule as the chip); a past range end does', () => {
    const rows = days('2026-08-20', '2026-08-25').map((d) => done(d));
    expect(calculateStreak(habit(), rows, '2026-08-26', 'UTC', undefined, '2026-08-26').current).toBe(6);
    expect(calculateStreak(habit(), rows, '2026-08-26', 'UTC', undefined, '2026-11-30').current).toBe(0);
    // Default today is the current date (frozen at 2026-11-30), so a 2026-08 range end is in the past.
    expect(calculateStreak(habit(), rows, '2026-08-26', 'UTC').current).toBe(0);
  });
  it('longest only counts this habit\'s entries', () => {
    const rows = [done('2026-08-20'), done('2026-08-21', { habit_id: 'other' }), done('2026-08-22')];
    expect(calculateStreak(habit(), rows, '2026-08-22', 'UTC', undefined, '2026-08-22')).toEqual({ current: 1, longest: 1 });
  });
});

describe('currentOnTimeStreak', () => {
  it('counts an on-time daily run', () => {
    const rows = days('2026-08-20', '2026-08-26').map((d) => done(d));
    expect(currentOnTimeStreak(habit(), rows, '2026-08-26', 'UTC', undefined, WINDOW)).toEqual({ count: 7, unit: 'day', capped: false });
  });
  it('a late entry breaks it', () => {
    const rows = days('2026-08-20', '2026-08-26').map((d) => done(d, { completed_late: d === '2026-08-23' }));
    expect(currentOnTimeStreak(habit(), rows, '2026-08-26', 'UTC', undefined, WINDOW).count).toBe(3);
  });
  it('skips break days without breaking', () => {
    const rows = [...days('2026-08-20', '2026-08-22'), ...days('2026-08-25', '2026-08-26')].map((d) => done(d));
    expect(currentOnTimeStreak(habit(), rows, '2026-08-26', 'UTC', undefined, WINDOW).count).toBe(2);
    expect(currentOnTimeStreak(habit(), rows, '2026-08-26', 'UTC', new Set(['2026-08-23', '2026-08-24']), WINDOW).count).toBe(5);
  });
  it('the as-of day not yet done does not break it; an earlier miss does', () => {
    const rows = days('2026-08-22', '2026-08-25').map((d) => done(d));
    expect(currentOnTimeStreak(habit(), rows, '2026-08-26', 'UTC', undefined, WINDOW, '2026-08-26').count).toBe(4);
    expect(currentOnTimeStreak(habit(), rows, '2026-08-27', 'UTC', undefined, WINDOW, '2026-08-27').count).toBe(0);
  });
  it('for a past as-of date (e.g. a past Day view), a miss on that day breaks it', () => {
    const rows = days('2026-08-22', '2026-08-25').map((d) => done(d));
    expect(currentOnTimeStreak(habit(), rows, '2026-08-26', 'UTC', undefined, WINDOW, '2026-08-28').count).toBe(0);
    expect(currentOnTimeStreak(habit(), rows, '2026-08-25', 'UTC', undefined, WINDOW, '2026-08-28').count).toBe(4);
    const weekly = habit({ schedule_type: 'times_per_week', schedule_config: { times: 2 }, created_at: '2026-08-03T12:00:00Z' });
    const met = ['2026-08-11', '2026-08-12', '2026-08-18', '2026-08-20'].map((d) => done(d));
    // As of Wed 08-26 viewed later, that week is judged as of that day: unmet, so it breaks.
    expect(currentOnTimeStreak(weekly, met, '2026-08-26', 'UTC', undefined, WINDOW, '2026-09-10').count).toBe(0);
  });
  it('times_per_week ignores completions after the as-of date in the same week', () => {
    const weekly = habit({ schedule_type: 'times_per_week', schedule_config: { times: 2 }, created_at: '2026-08-03T12:00:00Z' });
    // Weeks of 08-10 and 08-17 met; week of 08-24 has Mon 08-24 and Thu 08-27, so the quota is met on Thursday.
    const rows = ['2026-08-11', '2026-08-12', '2026-08-18', '2026-08-20', '2026-08-24', '2026-08-27'].map((d) => done(d));
    // Viewed as of Tue 08-25: only one done that week, so the quota was not yet met and it breaks.
    expect(currentOnTimeStreak(weekly, rows, '2026-08-25', 'UTC', undefined, WINDOW, '2026-09-10').count).toBe(0);
    // As of Thu 08-27 the quota is met.
    expect(currentOnTimeStreak(weekly, rows, '2026-08-27', 'UTC', undefined, WINDOW, '2026-09-10').count).toBe(3);
  });
  it('specific days count only scheduled days', () => {
    const specific = habit({ schedule_type: 'specific_days', schedule_config: { days: [1, 3, 5] } });
    const rows = ['2026-08-19', '2026-08-21', '2026-08-24'].map((d) => done(d));
    expect(currentOnTimeStreak(specific, rows, '2026-08-25', 'UTC', undefined, WINDOW)).toEqual({ count: 3, unit: 'day', capped: false });
  });
  it('times_per_week counts consecutive met weeks; the current week counts once met', () => {
    const weekly = habit({ schedule_type: 'times_per_week', schedule_config: { times: 2 }, created_at: '2026-08-03T12:00:00Z' });
    // Weeks of 08-03 (missed), 08-10 (met), 08-17 (met), 08-24 (current).
    const rows = ['2026-08-03', '2026-08-11', '2026-08-12', '2026-08-18', '2026-08-20'].map((d) => done(d));
    const today = '2026-08-26';
    expect(currentOnTimeStreak(weekly, rows, today, 'UTC', undefined, WINDOW, today)).toEqual({ count: 2, unit: 'week', capped: false });
    expect(currentOnTimeStreak(weekly, [...rows, done('2026-08-25')], today, 'UTC', undefined, WINDOW, today).count).toBe(2);
    expect(currentOnTimeStreak(weekly, [...rows, done('2026-08-25'), done('2026-08-26')], today, 'UTC', undefined, WINDOW, today).count).toBe(3);
    // An all-break week is skipped.
    const breaks = new Set(days('2026-08-17', '2026-08-23'));
    expect(currentOnTimeStreak(weekly, rows.filter((row) => row.completed_date < '2026-08-17'), today, 'UTC', breaks, WINDOW, today).count).toBe(1);
  });
  it('is capped when the run reaches the window start and the habit is older', () => {
    const old = habit({ created_at: '2026-06-01T00:00:00Z' });
    const rows = days('2026-08-01', '2026-08-26').map((d) => done(d));
    expect(currentOnTimeStreak(old, rows, '2026-08-26', 'UTC', undefined, WINDOW)).toEqual({ count: 26, unit: 'day', capped: true });
    // A habit created inside the window is exact, not capped.
    expect(currentOnTimeStreak(habit({ created_at: '2026-08-10T00:00:00Z' }), rows, '2026-08-26', 'UTC', undefined, WINDOW).capped).toBe(false);
    // A miss inside the window ends it uncapped.
    expect(currentOnTimeStreak(old, rows.filter((row) => row.completed_date !== '2026-08-05'), '2026-08-26', 'UTC', undefined, WINDOW)).toEqual({ count: 21, unit: 'day', capped: false });
    const weekly = habit({ schedule_type: 'times_per_week', schedule_config: { times: 1 }, created_at: '2026-06-01T00:00:00Z' });
    // Window 2026-08-01 is a Saturday: weeks from Monday 08-03 are read.
    expect(currentOnTimeStreak(weekly, rows, '2026-08-26', 'UTC', undefined, WINDOW)).toEqual({ count: 4, unit: 'week', capped: true });
  });
  it('a late habit (habitDaysLate > 0) has streak 0', () => {
    const specific = habit({ schedule_type: 'specific_days', schedule_config: { days: [1] }, carry_over: true });
    const rows = [done('2026-08-10'), done('2026-08-17')];
    expect(habitDaysLate(specific, rows, '2026-08-26', 'UTC', '2026-08-01')).toBeGreaterThan(0);
    expect(currentOnTimeStreak(specific, rows, '2026-08-26', 'UTC', undefined, WINDOW).count).toBe(0);
    const daily = [done('2026-08-23')];
    expect(habitDaysLate(habit(), daily, '2026-08-26', 'UTC', '2026-08-01')).toBeGreaterThan(0);
    expect(currentOnTimeStreak(habit(), daily, '2026-08-26', 'UTC', undefined, WINDOW).count).toBe(0);
  });
});


describe('late optional entries are neutral for streaks', () => {
  it.each([
    { name: 'break day', schedule: 'daily' as const, config: {}, breaks: new Set(['2026-08-25']), expected: 2 },
    { name: 'off day', schedule: 'specific_days' as const, config: { days: [1, 3] }, breaks: undefined, expected: 2 },
    { name: 'due day', schedule: 'daily' as const, config: {}, breaks: undefined, expected: 1 },
  ])('$name', ({ schedule, config, breaks, expected }) => {
    const h = habit({ created_at: '2026-08-24T00:00:00Z', schedule_type: schedule, schedule_config: config as Habit['schedule_config'] });
    const rows = [done('2026-08-24'), done('2026-08-25', { completed_late: true }), done('2026-08-26')];
    expect(currentOnTimeStreak(h, rows, '2026-08-26', 'UTC', breaks, '2026-08-24', '2026-08-27').count).toBe(expected);
    expect(calculateStreak(h, rows, '2026-08-26', 'UTC', breaks, '2026-08-27')).toEqual({ current: expected, longest: expected });
    expect(calculateHabitStats(h, rows, '2026-08-24', '2026-08-26', 'UTC', breaks)).toMatchObject({ totalScheduled: 3, totalCompleted: 3 });
  });
});

import { describe, expect, it } from 'vitest';
import { getHabitDayScore, getWeeklyQuotaProgress } from '@/lib/habits/schedule-rules';
import { calculateHabitStats, calculateStreak, currentOnTimeStreak } from '@/lib/stats/calculations';
import { calculateDailyProgress } from '@/lib/daily-progress';
import { habitDaysLate } from '@/lib/habits/lateness';
import { buildStatisticsAnalyticsModel } from '@/lib/stats/analytics';
import { getCalendarTone } from '@/lib/calendar-tone';
import type { DayTask, Habit, HabitCompletion } from '@/types/database';

const habit = (overrides: Partial<Habit> = {}): Habit => ({ id: 'h', user_id: 'u', category_id: null, name: 'Read', description: null, type: 'yes_no', target_value: null, target_unit: null, schedule_type: 'daily', schedule_config: {}, is_active: true, carry_over: false, created_at: '2026-08-24T00:00:00Z', updated_at: '', ...overrides });
const done = (date: string, overrides: Partial<HabitCompletion> = {}): HabitCompletion => ({ id: date, habit_id: 'h', completed_date: date, completed: true, value: null, input_text: null, input_image_url: null, completed_late: false, created_at: '', ...overrides });
const tue = '2026-08-25';
const breaks = new Set([tue]);

describe('daily scoring', () => {
  it.each([
    ['break done', habit(), done(tue), breaks, true, true, true],
    ['break undone', habit(), undefined, breaks, false, false, false],
    ['off-day done', habit({ schedule_type: 'specific_days', schedule_config: { days: [1, 3, 5] } }), done(tue), undefined, true, true, true],
    ['off-day undone', habit({ schedule_type: 'specific_days', schedule_config: { days: [1, 3, 5] } }), undefined, undefined, false, false, false],
    ['below-target break entry', habit({ type: 'count', target_value: 5 }), done(tue, { value: 2 }), breaks, false, false, false],
    ['failed break entry', habit(), done(tue, { completed: false }), breaks, false, false, false],
    ['negative tracker response is logged', habit({ type: 'tracker' }), done(tue, { completed: false, tracker_response: false }), breaks, true, true, true],
    ['below-target off-day entry', habit({ type: 'count', target_value: 5, schedule_type: 'specific_days', schedule_config: { days: [1] } }), done(tue, { value: 2 }), undefined, false, false, false],
    ['late break entry', habit(), done(tue, { completed_late: true }), breaks, true, true, false],
    ['before creation', habit({ created_at: '2026-08-26T00:00:00Z' }), done(tue), undefined, false, false, false],
    ['weekly excluded', habit({ schedule_type: 'times_per_week', schedule_config: { times: 2 } }), done(tue), undefined, false, false, false],
  ] as const)('%s', (_name, item, entry, days, scheduled, completed, onTime) => {
    expect(getHabitDayScore(item, entry, tue, 'UTC', days)).toEqual({ scheduled, completed, onTime, ...(completed && !onTime ? { isStreakNeutral: true } : {}) });
    expect(calculateDailyProgress({ habits: [item], completions: entry ? [entry] : [], dateKey: tue, timeZone: 'UTC', breakDays: days })).toMatchObject({ scheduled: Number(scheduled), completed: Number(completed), isBreak: Boolean(days?.has(tue)) });
  });

  it.each([true, false])('counts a break-day tick consistently: done=%s', (logged) => {
    const entries = [done('2026-08-24'), ...(logged ? [done(tue)] : []), done('2026-08-26')];
    const count = logged ? 3 : 2;
    expect(calculateHabitStats(habit(), entries, '2026-08-24', '2026-08-26', 'UTC', breaks)).toMatchObject({ totalScheduled: count, totalCompleted: count, currentStreak: count, longestStreak: count });
    expect(currentOnTimeStreak(habit(), entries, '2026-08-26', 'UTC', breaks, '2026-08-24', '2026-08-26')).toMatchObject({ count, capped: false });
    const model = buildStatisticsAnalyticsModel({ habits: [{ ...habit(), category: null }], completions: entries, dayTasks: [], range: { preset: 'custom', startDateKey: '2026-08-24', endDateKey: '2026-08-26' }, scope: { kind: 'all' }, timeZone: 'UTC', todayKey: '2026-08-26', breakDays: breaks });
    expect(model).toMatchObject({ totalScheduled: count, totalCompleted: count, completionRate: 100 });
    expect(model.daily[1]).toMatchObject({ isBreak: true, scheduled: Number(logged), completed: Number(logged) });
  });

  it('skips today undone and caps at the supplied history boundary', () => {
    const item = habit({ created_at: '2026-08-01T00:00:00Z' });
    expect(currentOnTimeStreak(item, [done(tue)], '2026-08-26', 'UTC', breaks, tue, '2026-08-26')).toMatchObject({ count: 1, capped: true });
  });

  it('keeps archived habit detail statistics and ignores future or pre-creation ticks', () => {
    expect(calculateStreak(habit({ is_active: false }), ['2026-08-22', '2026-08-23', '2026-08-24', '2026-08-27', '2026-08-28', '2026-08-29'].map((date) => done(date)), '2026-08-24', 'UTC')).toEqual({ current: 1, longest: 1 });
  });

  it('keeps the calendar break status and day tasks unscored when a habit is done', () => {
    const task: DayTask = { id: 't', user_id: 'u', name: 'Task', task_date: tue, type: 'yes_no', target_value: null, target_unit: null, current_value: null, completed_time: null, submitted_at: null, completed_at: `${tue}T10:00:00Z`, source_task_id: null, created_at: '', updated_at: '' };
    const progress = calculateDailyProgress({ habits: [habit()], completions: [done(tue)], dayTasks: [task], dateKey: tue, timeZone: 'UTC', breakDays: breaks });
    expect(progress).toMatchObject({ isBreak: true, scheduled: 1, completed: 1, dayTasksScheduled: 0, dayTasksCompleted: 0, completionPercentage: 100 });
    expect(getCalendarTone(progress.completionPercentage, { isFuture: false, isBreak: progress.isBreak }).status).toBe('break');
  });

  it.each([
    ['on a break day', habit(), breaks, 2],
    ['on an off-day', habit({ schedule_type: 'specific_days', schedule_config: { days: [1, 3, 5] } }), undefined, 2],
    ['on a due day', habit(), undefined, 1],
  ] as const)('a late entry %s counts toward rates and only a due day ends the streak', (_name, item, days, streak) => {
    const entries = [done('2026-08-24'), done(tue, { completed_late: true }), done('2026-08-26')];
    expect(calculateHabitStats(item, entries, '2026-08-24', '2026-08-26', 'UTC', days)).toMatchObject({ totalScheduled: 3, totalCompleted: 3, currentStreak: streak, longestStreak: streak });
    expect(currentOnTimeStreak(item, entries, '2026-08-26', 'UTC', days, '2026-08-24', '2026-08-26').count).toBe(streak);
    expect(getHabitDayScore(item, entries[1], tue, 'UTC', days).isStreakNeutral ?? false).toBe(streak === 2);
  });

  it('a late entry on a due day splits the longest streak', () => {
    const entries = ['2026-08-24', '2026-08-25', '2026-08-26', '2026-08-27', '2026-08-28', '2026-08-29'].map((date) => done(date, { completed_late: date === '2026-08-27' }));
    expect(calculateStreak(habit(), entries, '2026-08-29', 'UTC', undefined, '2026-08-29')).toEqual({ current: 2, longest: 3 });
  });

  it('starts scoring on the first local day of the habit', () => {
    const item = habit({ created_at: '2026-08-24T20:00:00Z' });
    expect(getHabitDayScore(item, done('2026-08-24'), '2026-08-24', 'UTC').scheduled).toBe(true);
    expect(getHabitDayScore(item, done('2026-08-24'), '2026-08-24', 'Asia/Jakarta').scheduled).toBe(false);
    expect(getHabitDayScore(item, done(tue), tue, 'Asia/Jakarta', breaks)).toEqual({ scheduled: true, completed: true, onTime: true });
  });

  it('counts a tick made before an interval schedule starts', () => {
    const item = habit({ schedule_type: 'every_x_days', schedule_config: { interval: 2, start_date: '2026-08-26' } });
    expect(calculateHabitStats(item, [done(tue), done('2026-08-26')], '2026-08-24', '2026-08-27', 'UTC')).toMatchObject({ totalScheduled: 2, totalCompleted: 2, currentStreak: 2, longestStreak: 2 });
  });

  it('a miss on a due day still counts beside a done break day', () => {
    expect(calculateHabitStats(habit(), [done('2026-08-24'), done(tue)], '2026-08-24', '2026-08-27', 'UTC', breaks)).toMatchObject({ totalScheduled: 4, totalCompleted: 2, completionRate: 50, currentStreak: 0, longestStreak: 2 });
  });

  it.each([true, false])('done off-day ends a miss run: done=%s', (logged) => {
    const item = habit({ schedule_type: 'specific_days', schedule_config: { days: [1, 3, 5] } });
    expect(habitDaysLate(item, [done(tue, { completed: logged })], '2026-08-26', 'UTC', '2026-08-24')).toBe(logged ? 0 : 2);
  });
});

describe('all-break weekly scoring', () => {
  const days = new Set(Array.from({ length: 7 }, (_, index) => `2026-08-${24 + index}`));
  it.each([0, 1, 2])('counts the week only at the plain quota: %s entries', (count) => {
    const item = habit({ schedule_type: 'times_per_week', schedule_config: { times: 2 } });
    const entries = Array.from({ length: count }, (_, index) => done(`2026-08-${24 + index}`));
    const met = count === 2;
    expect(getWeeklyQuotaProgress(item, entries, tue, 'UTC', days)).toMatchObject({ target: met ? 2 : 0, isBreakWeek: !met, isMet: true });
    expect(calculateHabitStats(item, entries, '2026-08-24', '2026-08-30', 'UTC', days)).toMatchObject({ totalScheduled: Number(met), totalCompleted: Number(met), currentStreak: Number(met), longestStreak: Number(met) });
  });

  it.each([
    [[], 2, false, 0],
    [['2026-08-24'], 2, false, 0],
    [['2026-08-24', '2026-08-25'], 2, true, 1],
  ] as const)('keeps the reduced target when only part of the week is on break: %j', (dates, target, met, completed) => {
    const item = habit({ schedule_type: 'times_per_week', schedule_config: { times: 3 } });
    const partly = new Set([...days].slice(0, 5));
    const entries = dates.map((date) => done(date));
    expect(getWeeklyQuotaProgress(item, entries, tue, 'UTC', partly)).toMatchObject({ target, isMet: met, isBreakWeek: false });
    expect(calculateHabitStats(item, entries, '2026-08-24', '2026-08-30', 'UTC', partly)).toMatchObject({ totalScheduled: 1, totalCompleted: completed });
  });

  it('caps a met break week at the quota unless extra entries are allowed', () => {
    const entries = ['2026-08-24', '2026-08-25', '2026-08-26'].map((date) => done(date));
    const item = habit({ schedule_type: 'times_per_week', schedule_config: { times: 2 } });
    expect(getWeeklyQuotaProgress(item, entries, tue, 'UTC', days)).toMatchObject({ target: 2, completed: 2, remaining: 0 });
    expect(getWeeklyQuotaProgress({ ...item, allow_over_target: true }, entries, tue, 'UTC', days)).toMatchObject({ target: 2, completed: 3, remaining: 0 });
  });
});

import { describe, expect, it } from 'vitest';
import { buildStatisticsAnalyticsModel } from '@/lib/stats/analytics';
import type { HabitCompletion } from '@/types/database';

const habit = (overrides = {}) => ({
  id: 'habit-1', user_id: 'user-1', category_id: 'health', name: 'Walk', description: null,
  type: 'count' as const, target_value: 10, target_unit: 'steps', schedule_type: 'daily' as const,
  schedule_config: {}, is_active: true, carry_over: false, is_private: false, created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z',
  category: { id: 'health', name: 'Health', color: '#4f8a65' }, ...overrides,
});
const completion = (overrides = {}): HabitCompletion => ({ id: 'completion-1', habit_id: 'habit-1', completed_date: '2026-08-01', completed: false, value: 12, input_text: null, input_image_url: null, completed_late: false, created_at: '2026-08-01T09:00:00Z', ...overrides });

describe('statistics analytics model', () => {
  it('marks list-task stats unavailable when their read failed', () => {
    const input = { habits: [habit()], completions: [], dayTasks: [], range: { preset: '7' as const, startDateKey: '2026-08-01', endDateKey: '2026-08-07' }, scope: { kind: 'all' as const }, timeZone: 'UTC' };
    expect(buildStatisticsAnalyticsModel({ ...input, listTasks: null }).listTasks).toBeNull();
    expect(buildStatisticsAnalyticsModel(input).listTasks).toEqual({ completed: 0, previousCompleted: 0 });
  });

  it('leaves break days unscheduled and marks them in the daily series', () => {
    const model = buildStatisticsAnalyticsModel({
      habits: [habit()], completions: [completion()], dayTasks: [],
      range: { preset: '7', startDateKey: '2026-08-01', endDateKey: '2026-08-07' }, scope: { kind: 'all' }, timeZone: 'UTC',
      breakDays: new Set(['2026-08-02', '2026-08-03']),
    });
    expect(model.totalScheduled).toBe(5);
    expect(model.daily.find((day) => day.date === '2026-08-02')?.isBreak).toBe(true);
    expect(model.habits[0].totalScheduled).toBe(5);
  });

  it('keeps habit trends separate from day tasks and provides target and category aggregates', () => {
    const model = buildStatisticsAnalyticsModel({
      habits: [habit()],
      completions: [completion(), completion({ id: 'previous', completed_date: '2026-07-31', value: 8 })],
      dayTasks: [{ id: 'task', user_id: 'user-1', name: 'Call', task_date: '2026-08-01', type: 'yes_no', target_value: null, target_unit: null, current_value: null, completed_time: null, submitted_at: null, completed_at: '2026-08-01T10:00:00Z', source_task_id: null, created_at: '2026-08-01T00:00:00Z', updated_at: '2026-08-01T00:00:00Z' }],
      range: { preset: '7', startDateKey: '2026-08-01', endDateKey: '2026-08-07' }, scope: { kind: 'all' }, timeZone: 'UTC',
    });
    expect(model.totalScheduled).toBe(7);
    expect(model.totalCompleted).toBe(1);
    expect(model.dayTasks).toMatchObject({ assigned: 1, completed: 1 });
    expect(model.categories).toMatchObject([{ name: 'Health', completed: 1, scheduled: 7 }]);
    expect(model.habits[0].targetComparison).toMatchObject({ kind: 'quantity', target: 10, average: 12, successRate: 100 });
  });

  it('applies a scope before every aggregate', () => {
    const model = buildStatisticsAnalyticsModel({
      habits: [habit(), habit({ id: 'habit-2', category_id: 'work', name: 'Plan', category: { id: 'work', name: 'Work', color: '#888888' } })],
      completions: [completion(), completion({ id: 'work', habit_id: 'habit-2', value: 10 })], dayTasks: [],
      range: { preset: '7', startDateKey: '2026-08-01', endDateKey: '2026-08-07' }, scope: { kind: 'category', id: 'work' }, timeZone: 'UTC',
    });
    expect(model.habits).toHaveLength(1);
    expect(model.habits[0].habitName).toBe('Plan');
    expect(model.topHabits.map((row) => row.habitName)).toEqual(['Plan']);
    expect(model.habitsNeedingAttention.map((row) => row.habitName)).toEqual(['Plan']);
    expect(model.categories).toMatchObject([{ name: 'Work' }]);
  });

  it('uses the previous period for the first rolling seven-day averages', () => {
    const model = buildStatisticsAnalyticsModel({
      habits: [habit()],
      completions: ['2026-07-26', '2026-07-27', '2026-07-28', '2026-07-29', '2026-07-30', '2026-07-31', '2026-08-01'].map((date) => completion({ id: date, completed_date: date })),
      dayTasks: [], range: { preset: '7', startDateKey: '2026-08-01', endDateKey: '2026-08-07' }, scope: { kind: 'all' }, timeZone: 'UTC',
    });
    expect(model.rollingAverage.slice(0, 3)).toEqual([100, 86, 71]);
  });

  it('keeps every current-range metric identical when previous-period rows are present', () => {
    const range = { preset: '7' as const, startDateKey: '2026-08-08', endDateKey: '2026-08-14' };
    const habits = [
      habit(),
      habit({ id: 'habit-2', name: 'Read', type: 'time', target_value: null, target_unit: null, target_time: '08:00', category_id: 'mind', category: { id: 'mind', name: 'Mind', color: '#888888' } }),
      habit({ id: 'habit-3', name: 'Weight', type: 'tracker', tracker_mode: 'number', target_value: null, target_unit: 'kg' }),
    ];
    const current = [
      completion({ id: 'c1', completed_date: '2026-08-08', value: 12 }),
      completion({ id: 'c2', completed_date: '2026-08-10', value: 4 }),
      completion({ id: 'c3', habit_id: 'habit-2', completed_date: '2026-08-09', completed: true, value: null, completed_time: '07:30' }),
      completion({ id: 'c4', habit_id: 'habit-3', completed_date: '2026-08-12', completed: true, value: 70 }),
    ];
    const previous = ['2026-08-01', '2026-08-02', '2026-08-03', '2026-08-05', '2026-08-07'].flatMap((date) => [
      completion({ id: `p1-${date}`, completed_date: date, value: 15 }),
      completion({ id: `p2-${date}`, habit_id: 'habit-2', completed_date: date, completed: true, value: null, completed_time: '09:00' }),
      completion({ id: `p3-${date}`, habit_id: 'habit-3', completed_date: date, completed: true, value: 90 }),
    ]);
    const build = (completions: HabitCompletion[]) => buildStatisticsAnalyticsModel({ habits, completions, dayTasks: [], range, scope: { kind: 'all' }, timeZone: 'UTC' });
    const without = build(current);
    const withPrevious = build([...previous, ...current]);
    expect(withPrevious.daily).toEqual(without.daily);
    expect(withPrevious.weekday).toEqual(without.weekday);
    expect(withPrevious.habits).toEqual(without.habits);
    expect(withPrevious.topHabits).toEqual(without.topHabits);
    expect(withPrevious.habitsNeedingAttention).toEqual(without.habitsNeedingAttention);
    expect(withPrevious.categories).toEqual(without.categories);
    expect(withPrevious.numericTrackers).toEqual(without.numericTrackers);
    expect([withPrevious.totalScheduled, withPrevious.totalCompleted, withPrevious.completionRate]).toEqual([without.totalScheduled, without.totalCompleted, without.completionRate]);
    expect(withPrevious.comparison.currentRate).toBe(without.comparison.currentRate);
  });

  it('reads the current streak from history before the range, like the streak chips, without changing period stats', () => {
    const range = { preset: '7' as const, startDateKey: '2026-08-25', endDateKey: '2026-08-31' };
    const weekly = habit({ id: 'habit-2', name: 'Gym', schedule_type: 'times_per_week', schedule_config: { times: 1 } });
    // Daily walk done every day of August; the weekly habit is done on Mon 08-17, the week before the previous period (08-18..08-24) starts.
    const august = Array.from({ length: 31 }, (_, i) => `2026-08-${String(i + 1).padStart(2, '0')}`);
    const rows = [
      ...august.map((date) => completion({ id: `w-${date}`, completed_date: date, completed: true })),
      completion({ id: 'g-17', habit_id: 'habit-2', completed_date: '2026-08-17', completed: true, value: null }),
    ];
    const build = (completions: HabitCompletion[]) => buildStatisticsAnalyticsModel({ habits: [habit(), weekly], completions, dayTasks: [], range, scope: { kind: 'all' }, timeZone: 'UTC' });
    const periodOnly = build(rows.filter((row) => row.completed_date >= '2026-08-18'));
    const withHistory = build(rows);
    const walk = withHistory.habits.find((row) => row.habitId === 'habit-1')!;
    expect(walk.currentStreak).toBe(31);
    expect(walk.longestStreak).toBe(31);
    expect(walk.completionRate).toBe(100);
    expect(walk.totalScheduled).toBe(7);
    // Rows before the previous period never reach the range or comparison figures.
    expect(withHistory.daily).toEqual(periodOnly.daily);
    expect(withHistory.previousDaily).toEqual(periodOnly.previousDaily);
    expect(withHistory.comparison).toEqual(periodOnly.comparison);
    expect([withHistory.totalScheduled, withHistory.totalCompleted]).toEqual([periodOnly.totalScheduled, periodOnly.totalCompleted]);
  });

  it('compares against the previous-period rows', () => {
    const range = { preset: '7' as const, startDateKey: '2026-08-08', endDateKey: '2026-08-14' };
    const current = ['2026-08-08', '2026-08-09'].map((date) => completion({ id: date, completed_date: date }));
    const previous = ['2026-08-01', '2026-08-02', '2026-08-03', '2026-08-04', '2026-08-05', '2026-08-06', '2026-08-07'].map((date) => completion({ id: date, completed_date: date }));
    const build = (completions: HabitCompletion[]) => buildStatisticsAnalyticsModel({ habits: [habit()], completions, dayTasks: [], range, scope: { kind: 'all' }, timeZone: 'UTC' });
    const model = build([...previous, ...current]);
    expect(model.previousRange).toEqual({ startDateKey: '2026-08-01', endDateKey: '2026-08-07' });
    expect(model.previousDaily.map((day) => day.completed)).toEqual([1, 1, 1, 1, 1, 1, 1]);
    expect(model.comparison).toEqual({ currentRate: 29, previousRate: 100, percentagePointDelta: -71 });
    expect(build(current).comparison).toEqual({ currentRate: 29, previousRate: 0, percentagePointDelta: 29 });
  });

  it('summarizes signed numeric tracker history and preserves its trend points', () => {
    const model = buildStatisticsAnalyticsModel({
      habits: [habit({ type: 'tracker', tracker_mode: 'number', target_value: null, target_unit: '°C', name: 'Temperature' })],
      completions: [completion({ value: -2, completed_date: '2026-08-01' }), completion({ id: 'zero', value: 0, completed_date: '2026-08-02' }), completion({ id: 'decimal', value: 1.5, completed_date: '2026-08-03' })],
      dayTasks: [], range: { preset: '7', startDateKey: '2026-08-01', endDateKey: '2026-08-07' }, scope: { kind: 'all' }, timeZone: 'UTC',
    });
    expect(model.numericTrackers[0]).toMatchObject({ latest: 1.5, average: -0.17, minimum: -2, maximum: 1.5, unit: '°C' });
    expect(model.numericTrackers[0].points.map((point) => point.value)).toEqual([-2, 0, 1.5]);
  });
});

describe('weekly habits in a range that cuts a week', () => {
  // 2026-12-21 is a Monday.
  const weekly = habit({ type: 'yes_no', target_value: null, target_unit: null, schedule_type: 'times_per_week', schedule_config: { times: 1 } });
  const done = (date: string, value: number | null = null) => completion({ id: date, completed_date: date, completed: true, value });
  const build = (start: string, end: string, todayKey: string, completions: HabitCompletion[], breakDays?: ReadonlySet<string>, item = weekly) => buildStatisticsAnalyticsModel({
    habits: [item], completions, dayTasks: [], range: { preset: 'custom', startDateKey: start, endDateKey: end }, scope: { kind: 'all' }, timeZone: 'UTC', todayKey, breakDays,
  });
  const row = (...args: Parameters<typeof build>) => {
    const [found] = build(...args).habits;
    return found && [found.totalCompleted, found.totalScheduled, found.currentStreak, found.longestStreak];
  };

  it('counts a completion earlier in the first week', () => {
    const model = build('2026-12-27', '2026-12-27', '2026-12-30', [done('2026-12-21')]);
    expect(model.habits[0]).toMatchObject({ totalCompleted: 1, totalScheduled: 1, completionRate: 100, currentStreak: 1, longestStreak: 1 });
    expect(model.categories).toMatchObject([{ completed: 1, scheduled: 1 }]);
    expect(model.topHabits).toMatchObject([{ completionRate: 100 }]);
    expect(model.habitsNeedingAttention).toEqual([]);
  });

  it('judges the last week on its days after the range when that week is over', () => {
    expect(row('2026-12-21', '2026-12-23', '2026-12-30', [done('2026-12-25')])).toEqual([1, 1, 1, 1]);
    expect(row('2026-12-21', '2026-12-23', '2026-12-30', [])).toEqual([0, 1, 0, 0]);
  });

  it('uses the break days after the range end', () => {
    const twice = { ...weekly, schedule_config: { times: 2 } };
    const breaks = new Set(['2026-12-22', '2026-12-23', '2026-12-24', '2026-12-25', '2026-12-26', '2026-12-27']);
    expect(row('2026-12-21', '2026-12-22', '2026-12-30', [done('2026-12-21')], breaks, twice)).toEqual([1, 1, 1, 1]);
  });

  it('does not count the running week as missed', () => {
    const lastWeek = [done('2026-12-15')];
    expect(row('2026-12-14', '2026-12-23', '2026-12-23', lastWeek)).toEqual([1, 1, 1, 1]);
    // Same when the range stops a day or two before today.
    expect(row('2026-12-14', '2026-12-22', '2026-12-24', lastWeek)).toEqual([1, 1, 1, 1]);
    expect(row('2026-12-14', '2026-12-22', '2026-12-24', [...lastWeek, done('2026-12-24')])).toEqual([2, 2, 2, 2]);
    // And on its last day, a Sunday: it can still be met today.
    expect(row('2026-12-14', '2026-12-25', '2026-12-27', lastWeek)?.slice(0, 2)).toEqual([1, 1]);
    expect(row('2026-12-14', '2026-12-25', '2026-12-27', [...lastWeek, done('2026-12-27')])?.slice(0, 2)).toEqual([2, 2]);
  });

  it('keeps values, daily totals and the comparison inside the range', () => {
    const count = habit({ schedule_type: 'times_per_week', schedule_config: { times: 1 }, target_value: 10 });
    const inside = [done('2026-12-23', 20)];
    const outside = [done('2026-12-21', 90), done('2026-12-26', 90)];
    const model = build('2026-12-22', '2026-12-24', '2026-12-30', [...outside, ...inside], undefined, count);
    expect(model.habits[0]).toMatchObject({ totalCompleted: 1, totalScheduled: 1, averageValue: 20 });
    expect(model.habits[0].targetComparison).toMatchObject({ average: 20 });
    expect(model.topHabits[0].averageValue).toBe(20);
    const daily = habit();
    const narrow = build('2026-12-22', '2026-12-24', '2026-12-30', inside, undefined, daily);
    const wide = build('2026-12-22', '2026-12-24', '2026-12-30', [...inside, done('2026-12-26', 90)], undefined, daily);
    expect(wide).toEqual(narrow);
  });
});

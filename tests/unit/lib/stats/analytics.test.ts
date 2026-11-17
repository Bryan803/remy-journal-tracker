import { describe, expect, it } from 'vitest';
import { buildStatisticsAnalyticsModel } from '@/lib/stats/analytics';
import type { HabitCompletion } from '@/types/database';

const habit = (overrides = {}) => ({
  id: 'habit-1', user_id: 'user-1', category_id: 'health', name: 'Walk', description: null,
  type: 'count' as const, target_value: 10, target_unit: 'steps', schedule_type: 'daily' as const,
  schedule_config: {}, is_active: true, is_private: false, created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z',
  category: { id: 'health', name: 'Health', color: '#4f8a65' }, ...overrides,
});
const completion = (overrides = {}): HabitCompletion => ({ id: 'completion-1', habit_id: 'habit-1', completed_date: '2026-08-01', completed: false, value: 12, input_text: null, input_image_url: null, created_at: '2026-08-01T09:00:00Z', ...overrides });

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

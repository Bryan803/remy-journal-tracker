import { describe, it, expect } from 'vitest';
import {
  calculateCompletionRate,
  calculateStreak as calculateStreakForKey,
  calculateHabitStats as calculateHabitStatsForKey,
  calculateDailyStats as calculateDailyStatsForKey,
  calculateWeeklyStats as calculateWeeklyStatsForKey,
  calculateOverallStats as calculateOverallStatsForKey,
  getTopHabits as getTopHabitsForKey,
  getHabitsNeedingAttention as getHabitsNeedingAttentionForKey,
  previousPeriodRange,
  comparePeriods,
  calculateWeekdayStats,
  calculateDayTaskStats,
  circularMedianMinutes,
} from '@/lib/stats/calculations';
import type { DayTask, Habit, HabitCompletion } from '@/types/database';

const dateKey = (date: Date) => date.toISOString().slice(0, 10);
const calculateStreak = (habit: Habit, completions: HabitCompletion[], endDate = new Date()) => calculateStreakForKey(habit, completions, dateKey(endDate), 'UTC');
const calculateHabitStats = (habit: Habit, completions: HabitCompletion[], startDate: Date, endDate: Date) => calculateHabitStatsForKey(habit, completions, dateKey(startDate), dateKey(endDate), 'UTC');
const calculateDailyStats = (habits: Habit[], completions: HabitCompletion[], startDate: Date, endDate: Date) => calculateDailyStatsForKey(habits, completions, dateKey(startDate), dateKey(endDate), 'UTC');
const calculateWeeklyStats = (habits: Habit[], completions: HabitCompletion[], weekDate: Date) => calculateWeeklyStatsForKey(habits, completions, dateKey(weekDate), 'UTC');
const calculateOverallStats = (habits: Habit[], completions: HabitCompletion[], startDate: Date, endDate: Date) => calculateOverallStatsForKey(habits, completions, dateKey(startDate), dateKey(endDate), 'UTC');
const getTopHabits = (habits: Habit[], completions: HabitCompletion[], startDate: Date, endDate: Date, limit?: number) => getTopHabitsForKey(habits, completions, dateKey(startDate), dateKey(endDate), 'UTC', limit);
const getHabitsNeedingAttention = (habits: Habit[], completions: HabitCompletion[], startDate: Date, endDate: Date, limit?: number) => getHabitsNeedingAttentionForKey(habits, completions, dateKey(startDate), dateKey(endDate), 'UTC', limit);

const createMockHabit = (overrides: Partial<Habit> = {}): Habit => ({
  id: 'habit-1',
  user_id: 'user-1',
  category_id: null,
  name: 'Test Habit',
  description: null,
  type: 'yes_no',
  target_value: null,
  target_unit: null,
  schedule_type: 'daily',
  schedule_config: {},
  is_active: true,
  carry_over: false,
  created_at: '2024-01-01T00:00:00Z',
  updated_at: '2024-01-01T00:00:00Z',
  ...overrides,
});

const createMockCompletion = (
  overrides: Partial<HabitCompletion> = {}
): HabitCompletion => ({
  id: 'completion-1',
  habit_id: 'habit-1',
  completed_date: '2024-01-15',
  completed: true,
  value: null,
  input_text: null,
  input_image_url: null,
  completed_late: false,
  created_at: '2024-01-15T00:00:00Z',
  ...overrides,
});

describe('calculateCompletionRate', () => {
  it('should return 0 when total is 0', () => {
    expect(calculateCompletionRate(0, 0)).toBe(0);
  });

  it('should return 100 when all completed', () => {
    expect(calculateCompletionRate(10, 10)).toBe(100);
  });

  it('should return 50 when half completed', () => {
    expect(calculateCompletionRate(5, 10)).toBe(50);
  });

  it('should round to nearest integer', () => {
    expect(calculateCompletionRate(1, 3)).toBe(33);
  });
});

describe('calculateStreak', () => {
  it('should return 0 for no completions', () => {
    const habit = createMockHabit();
    const result = calculateStreak(habit, []);
    expect(result.current).toBe(0);
    expect(result.longest).toBe(0);
  });

  it('should calculate current streak correctly', () => {
    const habit = createMockHabit();
    const completions = [
      createMockCompletion({ completed_date: '2024-01-03' }),
      createMockCompletion({ id: 'c2', completed_date: '2024-01-02' }),
      createMockCompletion({ id: 'c3', completed_date: '2024-01-01' }),
    ];

    const result = calculateStreak(habit, completions, new Date('2024-01-03'));
    expect(result.current).toBe(3);
    expect(result.longest).toBe(3);
  });
});

describe('calculateHabitStats', () => {
  it('should calculate stats for a habit with no completions', () => {
    const habit = createMockHabit();
    const startDate = new Date('2024-01-01');
    const endDate = new Date('2024-01-07');

    const stats = calculateHabitStats(habit, [], startDate, endDate);

    expect(stats.habitId).toBe('habit-1');
    expect(stats.habitName).toBe('Test Habit');
    expect(stats.totalScheduled).toBe(7);
    expect(stats.totalCompleted).toBe(0);
    expect(stats.completionRate).toBe(0);
  });

  it('should calculate stats for a habit with completions', () => {
    const habit = createMockHabit();
    const completions = [
      createMockCompletion({ completed_date: '2024-01-01' }),
      createMockCompletion({ id: 'c2', completed_date: '2024-01-02' }),
      createMockCompletion({ id: 'c3', completed_date: '2024-01-03' }),
    ];
    const startDate = new Date('2024-01-01');
    const endDate = new Date('2024-01-07');

    const stats = calculateHabitStats(habit, completions, startDate, endDate);

    expect(stats.totalScheduled).toBe(7);
    expect(stats.totalCompleted).toBe(3);
    expect(stats.completionRate).toBe(43);
  });

  it('should calculate average value for count habits', () => {
    const habit = createMockHabit({ type: 'count', target_value: 10 });
    const completions = [
      createMockCompletion({ completed_date: '2024-01-01', value: 10 }),
      createMockCompletion({
        id: 'c2',
        completed_date: '2024-01-02',
        value: 10,
      }),
      createMockCompletion({
        id: 'c3',
        completed_date: '2024-01-03',
        value: 12,
      }),
    ];
    const startDate = new Date('2024-01-01');
    const endDate = new Date('2024-01-07');

    const stats = calculateHabitStats(habit, completions, startDate, endDate);

    expect(stats.averageValue).toBe(10.7);
  });

  it('interprets one count record consistently in rate, streaks, and completed-value averages', () => {
    const habit = createMockHabit({ type: 'count', target_value: 8 });
    const completions = [
      createMockCompletion({ completed_date: '2024-01-01', completed: true, value: 1 }),
      createMockCompletion({ id: 'complete', completed_date: '2024-01-02', completed: false, value: 8 }),
    ];
    const stats = calculateHabitStats(habit, completions, new Date('2024-01-01'), new Date('2024-01-02'));
    expect(stats).toMatchObject({ totalCompleted: 1, completionRate: 50, currentStreak: 1, longestStreak: 1, averageValue: 8 });
  });
});

describe('weekly habit stats before the habit existed', () => {
  // Created on Wed 2026-12-23 in UTC, already Thu 2026-12-24 in Jakarta.
  const weekly = createMockHabit({ schedule_type: 'times_per_week', schedule_config: { times: 1 }, created_at: '2026-12-23T18:00:00Z' });
  const rows = [createMockCompletion({ completed_date: '2026-12-24' })];

  it('counts weeks from the one the habit was created in', () => {
    expect(calculateHabitStatsForKey(weekly, rows, '2026-12-01', '2026-12-27', 'Asia/Jakarta')).toMatchObject({ totalScheduled: 1, totalCompleted: 1, completionRate: 100 });
  });

  it('schedules nothing in a range wholly before creation', () => {
    expect(calculateHabitStatsForKey(weekly, rows, '2026-12-01', '2026-12-20', 'Asia/Jakarta')).toMatchObject({ totalScheduled: 0, totalCompleted: 0 });
  });
});

describe('calculateDailyStats', () => {
  it('should return daily breakdown for date range', () => {
    const habits = [createMockHabit()];
    const completions = [
      createMockCompletion({ completed_date: '2024-01-01' }),
    ];
    const startDate = new Date('2024-01-01');
    const endDate = new Date('2024-01-03');

    const stats = calculateDailyStats(habits, completions, startDate, endDate);

    expect(stats.length).toBe(3);
    expect(stats[0].date).toBe('2024-01-01');
    expect(stats[0].completed).toBe(1);
    expect(stats[1].completed).toBe(0);
  });
});

describe('calculateWeeklyStats', () => {
  it('should calculate weekly stats', () => {
    const habits = [createMockHabit()];
    const completions = [
      createMockCompletion({ completed_date: '2024-01-15' }),
      createMockCompletion({ id: 'c2', completed_date: '2024-01-16' }),
    ];

    const stats = calculateWeeklyStats(
      habits,
      completions,
      new Date('2024-01-17')
    );

    expect(stats.dailyBreakdown.length).toBe(7);
    expect(stats).toMatchObject({ weekStart: '2024-01-15', weekEnd: '2024-01-21', totalScheduled: 7, totalCompleted: 2, completionRate: 29 });
    expect(stats.dailyBreakdown.map((day) => [day.date, day.completed])).toEqual([
      ['2024-01-15', 1], ['2024-01-16', 1], ['2024-01-17', 0], ['2024-01-18', 0], ['2024-01-19', 0], ['2024-01-20', 0], ['2024-01-21', 0],
    ]);
  });

  it('reports zero for a week without completions', () => {
    const stats = calculateWeeklyStats([createMockHabit()], [], new Date('2024-01-17'));
    expect(stats).toMatchObject({ totalScheduled: 7, totalCompleted: 0, completionRate: 0 });
    expect(stats.dailyBreakdown.map((day) => day.completed)).toEqual([0, 0, 0, 0, 0, 0, 0]);
  });
});

describe('calculateOverallStats', () => {
  it('should calculate overall stats', () => {
    const habits = [
      createMockHabit(),
      createMockHabit({ id: 'habit-2', name: 'Habit 2' }),
    ];
    const completions = [
      createMockCompletion({ completed_date: '2024-01-01' }),
    ];
    const startDate = new Date('2024-01-01');
    const endDate = new Date('2024-01-07');

    const stats = calculateOverallStats(
      habits,
      completions,
      startDate,
      endDate
    );

    expect(stats.totalHabits).toBe(2);
    expect(stats.activeHabits).toBe(2);
  });
});

describe('getTopHabits', () => {
  it('should return top performing habits sorted by completion rate', () => {
    const habits = [
      createMockHabit({ id: 'h1', name: 'Low' }),
      createMockHabit({ id: 'h2', name: 'High' }),
    ];
    const completions = [
      createMockCompletion({ habit_id: 'h2', completed_date: '2024-01-01' }),
      createMockCompletion({
        id: 'c2',
        habit_id: 'h2',
        completed_date: '2024-01-02',
      }),
      createMockCompletion({
        id: 'c3',
        habit_id: 'h2',
        completed_date: '2024-01-03',
      }),
    ];
    const startDate = new Date('2024-01-01');
    const endDate = new Date('2024-01-03');

    const top = getTopHabits(habits, completions, startDate, endDate, 5);

    expect(top[0].habitName).toBe('High');
    expect(top[0].completionRate).toBe(100);
  });
});

describe('getHabitsNeedingAttention', () => {
  it('should return habits with lowest completion rates', () => {
    const habits = [
      createMockHabit({ id: 'h1', name: 'Low' }),
      createMockHabit({ id: 'h2', name: 'High' }),
    ];
    const completions = [
      createMockCompletion({ habit_id: 'h2', completed_date: '2024-01-01' }),
      createMockCompletion({
        id: 'c2',
        habit_id: 'h2',
        completed_date: '2024-01-02',
      }),
      createMockCompletion({
        id: 'c3',
        habit_id: 'h2',
        completed_date: '2024-01-03',
      }),
    ];
    const startDate = new Date('2024-01-01');
    const endDate = new Date('2024-01-03');

    const attention = getHabitsNeedingAttention(
      habits,
      completions,
      startDate,
      endDate,
      5
    );

    expect(attention[0].habitName).toBe('Low');
    expect(attention[0].completionRate).toBe(0);
  });
});

describe('statistics range helpers', () => {
  it('compares the immediately preceding equal-length period', () => {
    expect(previousPeriodRange('2026-08-01', '2026-08-07')).toEqual({ startDateKey: '2026-07-25', endDateKey: '2026-07-31' });
    expect(comparePeriods([{ date: '2026-08-01', scheduled: 4, completed: 3, completionRate: 75, habitsScheduled: 4, habitsCompleted: 3, dayTasksScheduled: 0, dayTasksCompleted: 0, carryoverTasks: 0 }], [{ date: '2026-07-25', scheduled: 4, completed: 2, completionRate: 50, habitsScheduled: 4, habitsCompleted: 2, dayTasksScheduled: 0, dayTasksCompleted: 0, carryoverTasks: 0 }])).toMatchObject({ currentRate: 75, previousRate: 50, percentagePointDelta: 25 });
  });

  it('aggregates weekday rates without fabricating a rate for empty weekdays', () => {
    const weekdays = calculateWeekdayStats([{ date: '2026-08-03', scheduled: 2, completed: 1, completionRate: 50, habitsScheduled: 2, habitsCompleted: 1, dayTasksScheduled: 0, dayTasksCompleted: 0, carryoverTasks: 0 }]);
    expect(weekdays[1]).toMatchObject({ scheduled: 2, completed: 1, completionRate: 50 });
    expect(weekdays[2].completionRate).toBeNull();
  });

  it('uses a circular median around midnight', () => {
    expect(circularMedianMinutes([5, 1435])).toBe(0);
    expect(circularMedianMinutes([])).toBeNull();
  });

  it('reports same-day, late, and open carryover day tasks separately', () => {
    const task = (id: string, taskDate: string, completedAt: string | null): DayTask => ({ id, user_id: 'user', name: id, task_date: taskDate, type: 'yes_no', target_value: null, target_unit: null, current_value: null, completed_time: null, submitted_at: null, completed_at: completedAt, source_task_id: null, created_at: `${taskDate}T00:00:00.000Z`, updated_at: '' });
    const stats = calculateDayTaskStats([task('same', '2026-08-01', '2026-08-01T12:00:00.000Z'), task('late', '2026-08-01', '2026-08-03T12:00:00.000Z'), task('open', '2026-08-02', null)], '2026-08-01', '2026-08-04', 'UTC');
    expect(stats).toMatchObject({ assigned: 3, completed: 2, sameDayCompleted: 1, carriedOver: 2, completedLate: 1, averageDaysLate: 2, openCarryover: 1, oldestOpenCarryoverDays: 2 });
  });
});

describe('break days', () => {
  const range = (start: string, end: string) => { const out: string[] = []; for (let d = new Date(`${start}T00:00:00Z`); dateKey(d) <= end; d = new Date(d.getTime() + 86_400_000)) out.push(dateKey(d)); return out; };
  const doneOn = (dates: string[]) => dates.map((date) => createMockCompletion({ id: date, completed_date: date }));

  it('streak survives a 3-day break', () => {
    const habit = createMockHabit();
    const completions = doneOn([...range('2024-03-01', '2024-03-05'), ...range('2024-03-09', '2024-03-10')]);
    const breaks = new Set(range('2024-03-06', '2024-03-08'));
    expect(calculateStreakForKey(habit, completions, '2024-03-10', 'UTC')).toEqual({ current: 2, longest: 5 });
    expect(calculateStreakForKey(habit, completions, '2024-03-10', 'UTC', breaks)).toEqual({ current: 7, longest: 7 });
  });

  it('all-break week skipped in weekly streak', () => {
    const weekly = createMockHabit({ schedule_type: 'times_per_week', schedule_config: { times: 2 }, created_at: '2024-03-04T00:00:00Z' });
    // Weeks: Mon 03-04 (met), Mon 03-11 (all break, nothing logged), Mon 03-18 (met).
    const completions = doneOn(['2024-03-04', '2024-03-05', '2024-03-18', '2024-03-19']);
    const breaks = new Set(range('2024-03-11', '2024-03-17'));
    expect(calculateStreakForKey(weekly, completions, '2024-03-24', 'UTC')).toEqual({ current: 1, longest: 1 });
    expect(calculateStreakForKey(weekly, completions, '2024-03-24', 'UTC', breaks)).toEqual({ current: 2, longest: 2 });
  });

  it('weekly habit stats skip an all-break week', () => {
    const weekly = createMockHabit({ schedule_type: 'times_per_week', schedule_config: { times: 2 }, created_at: '2024-03-04T00:00:00Z' });
    const completions = doneOn(['2024-03-04', '2024-03-05']);
    const breaks = new Set(range('2024-03-11', '2024-03-17'));
    expect(calculateHabitStatsForKey(weekly, completions, '2024-03-04', '2024-03-17', 'UTC', breaks)).toMatchObject({ totalScheduled: 1, totalCompleted: 1, completionRate: 100 });
  });

  it('daily habit stats do not schedule break days', () => {
    const habit = createMockHabit();
    const breaks = new Set(range('2024-03-02', '2024-03-03'));
    expect(calculateHabitStatsForKey(habit, doneOn(['2024-03-01']), '2024-03-01', '2024-03-03', 'UTC', breaks)).toMatchObject({ totalScheduled: 1, totalCompleted: 1 });
  });

  it('daily stats mark break days as break, not scheduled', () => {
    const habit = createMockHabit();
    const stats = calculateDailyStatsForKey([habit], [], '2024-03-01', '2024-03-02', 'UTC', [], new Set(['2024-03-02']));
    expect(stats.map((day) => [day.date, day.scheduled, day.isBreak])).toEqual([['2024-03-01', 1, false], ['2024-03-02', 0, true]]);
  });
});

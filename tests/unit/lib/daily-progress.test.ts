import { describe, expect, it } from 'vitest';
import { calculateDailyProgress, calculateDailyProgressFromIndex, createDailyProgressIndex, getCarryoverDayTasksAsOf, getTaskAssignmentDateAsOf, dateKeyFromTimestamp } from '@/lib/daily-progress';
import { calculateDailyStats } from '@/lib/stats';
import { getCalendarTone } from '@/lib/calendar-tone';
import type { DayTask, Habit, HabitCompletion } from '@/types/database';

const timeZone = 'Asia/Bangkok';
const habit = (overrides: Partial<Habit> = {}): Habit => ({ id: 'habit-1', user_id: 'user-1', category_id: null, name: 'Habit', description: null, type: 'yes_no', target_value: null, target_unit: null, schedule_type: 'daily', schedule_config: {}, is_active: true, carry_over: false, created_at: '2026-08-01T00:00:00Z', updated_at: '', ...overrides });
const completion = (overrides: Partial<HabitCompletion> = {}): HabitCompletion => ({ id: 'completion-1', habit_id: 'habit-1', completed_date: '2026-08-03', completed: true, value: null, input_text: null, input_image_url: null, completed_late: false, created_at: '', ...overrides });
const task = (overrides: Partial<DayTask> = {}): DayTask => ({ id: 'task-1', user_id: 'user-1', name: 'Task', task_date: '2026-08-01', type: 'yes_no', target_value: null, target_unit: null, current_value: null, completed_time: null, submitted_at: null, completed_at: null, source_task_id: null, created_at: '', updated_at: '', ...overrides });

describe('historical day-task carryover', () => {
  const completedBefore = task({ id: 'before', completed_at: '2026-08-02T05:00:00Z' });
  const completedOn = task({ id: 'on', completed_at: '2026-08-03T05:00:00Z' });
  const completedAfter = task({ id: 'after', completed_at: '2026-08-05T05:00:00Z' });
  const open = task({ id: 'open' });
  const today = task({ id: 'today', task_date: '2026-08-03' });
  const tasks = [completedBefore, completedOn, completedAfter, open, today];

  it('uses completed_at as an as-of boundary', () => {
    expect(getCarryoverDayTasksAsOf(tasks, '2026-08-03', timeZone).map((item) => item.id)).toEqual(['after', 'open']);
    expect(getCarryoverDayTasksAsOf(tasks, '2026-08-05', timeZone).map((item) => item.id)).toEqual(['open', 'today']);
  });

  it('excludes carryover from the later denominator and counts the assigned task once', () => {
    const onAssigned = calculateDailyProgress({ dateKey: '2026-08-01', timeZone, habits: [], completions: [], dayTasks: [completedAfter] });
    const later = calculateDailyProgress({ dateKey: '2026-08-03', timeZone, habits: [], completions: [], dayTasks: [completedAfter] });
    expect(onAssigned.scheduled).toBe(1); expect(later.scheduled).toBe(0); expect(later.carryoverTasks).toBe(1);
  });
});

describe('explicit task assignment history', () => {
  it('uses the latest assignment event available on the selected day', () => {
    const item = task({ task_date: '2026-08-05' });
    const events = [
      { id: 'initial', task_id: item.id, user_id: 'user-1', assigned_date: '2026-08-01', effective_at: '2026-08-01T01:00:00Z', created_at: '' },
      { id: 'moved', task_id: item.id, user_id: 'user-1', assigned_date: '2026-08-05', effective_at: '2026-08-04T01:00:00Z', created_at: '' },
    ];
    expect(getTaskAssignmentDateAsOf(item, events, '2026-08-03', 'UTC')).toBe('2026-08-01');
    expect(getTaskAssignmentDateAsOf(item, events, '2026-08-05', 'UTC')).toBe('2026-08-05');
  });
});

describe('completion and timezone contracts', () => {
  it('uses the same count completion rule in daily totals', () => {
    const countHabit = habit({ type: 'count', target_value: 3 });
    expect(calculateDailyProgress({ dateKey: '2026-08-03', timeZone, habits: [countHabit], completions: [completion({ completed: true, value: 1 })] }).completed).toBe(0);
    expect(calculateDailyProgress({ dateKey: '2026-08-03', timeZone, habits: [countHabit], completions: [completion({ completed: false, value: 3 })] }).completed).toBe(1);
  });

  it('converts timestamps only with the explicit timezone while DATE values remain unchanged', () => {
    expect(dateKeyFromTimestamp('2026-08-02T18:00:00.000Z', 'Asia/Bangkok')).toBe('2026-08-03');
    expect(dateKeyFromTimestamp('2026-08-03T03:00:00.000Z', 'America/Los_Angeles')).toBe('2026-08-02');
    const lateCreated = habit({ created_at: '2026-08-02T18:00:00.000Z' });
    expect(calculateDailyProgress({ dateKey: '2026-08-02', timeZone, habits: [lateCreated], completions: [completion({ completed_date: '2026-08-02' })] }).scheduled).toBe(0);
    expect(calculateDailyProgress({ dateKey: '2026-08-03', timeZone, habits: [lateCreated], completions: [completion()] }).date).toBe('2026-08-03');
  });
});

describe('indexed range progress', () => {
  it('matches the single-day path and carries tasks into and out of the range once', () => {
    const tasks = [task({ id: 'carry', completed_at: '2026-08-03T05:00:00Z' }), task({ id: 'assigned', task_date: '2026-08-02', completed_at: '2026-08-02T05:00:00Z' })];
    const index = createDailyProgressIndex({ habits: [habit()], completions: [completion({ completed_date: '2026-08-02' })], dayTasks: tasks, timeZone });
    const range = calculateDailyStats([habit()], [completion({ completed_date: '2026-08-02' })], '2026-08-02', '2026-08-04', timeZone, tasks);
    expect(range.map((day) => day.carryoverTasks)).toEqual([1, 0, 0]);
    for (const day of range) {
      const single = calculateDailyProgress({ dateKey: day.date, timeZone, habits: [habit()], completions: [completion({ completed_date: '2026-08-02' })], dayTasks: tasks });
      const indexed = calculateDailyProgressFromIndex({ dateKey: day.date, index });
      const { completionPercentage: indexedPercentage, ...indexedSummary } = indexed;
      const { completionPercentage: singlePercentage, ...singleSummary } = single;
      expect(day).toEqual(indexedSummary);
      expect(day).toEqual(singleSummary);
      expect(indexedPercentage).toBe(singlePercentage);
    }
  });

  it('indexes a large fixture once rather than rescanning all completions per day', () => {
    const habits = Array.from({ length: 20 }, (_, index) => habit({ id: `h-${index}` }));
    const completions = Array.from({ length: 2_000 }, (_, index) => completion({ id: `c-${index}`, habit_id: `h-${index % 20}`, completed_date: `2026-07-${String((index % 28) + 1).padStart(2, '0')}` }));
    const index = createDailyProgressIndex({ habits, completions, timeZone });
    expect(index.completionsByDate.size).toBe(28);
    expect(calculateDailyStats(habits, completions, '2026-07-01', '2026-07-28', timeZone)).toHaveLength(28);
  });
});

describe('break days', () => {
  it("break day → null percentage and 'break' status even with an assigned task", () => {
    const progress = calculateDailyProgress({ dateKey: '2026-08-03', timeZone, habits: [habit()], completions: [], dayTasks: [task({ task_date: '2026-08-03' })], breakDays: new Set(['2026-08-03']) });
    expect(progress).toMatchObject({ isBreak: true, scheduled: 0, completionPercentage: null, completionRate: 0 });
    expect(getCalendarTone(progress.completionPercentage, { isFuture: false, isBreak: progress.isBreak }).status).toBe('break');
  });

  it('non-break days are scored normally and marked isBreak false', () => {
    const index = createDailyProgressIndex({ timeZone, habits: [habit()], completions: [completion()], breakDays: new Set(['2026-08-04']) });
    expect(calculateDailyProgressFromIndex({ dateKey: '2026-08-03', index })).toMatchObject({ isBreak: false, scheduled: 1, completionPercentage: 100 });
    expect(calculateDailyProgressFromIndex({ dateKey: '2026-08-04', index })).toMatchObject({ isBreak: true, scheduled: 0 });
  });
});

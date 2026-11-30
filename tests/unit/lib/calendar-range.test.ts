import { describe, expect, it } from 'vitest';
import { createCalendarRangeData, reminderDateKeys } from '@/lib/calendar-range';
import type { DayTask, Habit } from '@/types/database';

const task = (overrides: Partial<DayTask> = {}): DayTask => ({
  id: 'task-1', user_id: 'user-1', name: 'Plan', task_date: '2026-08-01', type: 'yes_no', target_value: null, target_unit: null,
  current_value: null, completed_time: null, submitted_at: null, completed_at: null, source_task_id: null, created_at: '2026-08-01T01:00:00.000Z', updated_at: '', ...overrides,
});
const habit = (overrides: Partial<Habit> = {}): Habit => ({
  id: 'habit-1', user_id: 'user-1', category_id: null, name: 'Habit', description: null, type: 'yes_no', target_value: null, target_unit: null,
  schedule_type: 'daily', schedule_config: {}, is_active: true, carry_over: false, created_at: '2026-08-01T00:00:00.000Z', updated_at: '', ...overrides,
});

describe('calendar range normalization', () => {
  it('carries the break days inside the range, sorted, as a serialisable array', () => {
    const data = createCalendarRangeData(
      { startDateKey: '2026-08-01', endDateKey: '2026-08-05', timeZone: 'UTC', failureThreshold: 65 },
      { habits: [], completions: [], dayTasks: [], assignmentEvents: [], journalDates: [], reminderDates: [], breakDays: ['2026-08-06', '2026-08-04', '2026-07-31', '2026-08-01'] },
    );
    expect(data.breakDays).toEqual(['2026-08-01', '2026-08-04']);
  });

  it('assigns tasks by their historical owner and never counts carryover in a later denominator', () => {
    const moved = task({ id: 'moved', task_date: '2026-08-05' });
    const data = createCalendarRangeData(
      { startDateKey: '2026-08-01', endDateKey: '2026-08-05', timeZone: 'UTC', failureThreshold: 65 },
      {
        habits: [habit()], completions: [], dayTasks: [moved], journalDates: ['2026-08-03'], reminderDates: ['2026-08-04'],
        assignmentEvents: [
          { id: 'initial', task_id: moved.id, user_id: 'user-1', assigned_date: '2026-08-01', effective_at: '2026-08-01T01:00:00.000Z', created_at: '' },
          { id: 'moved', task_id: moved.id, user_id: 'user-1', assigned_date: '2026-08-05', effective_at: '2026-08-04T01:00:00.000Z', created_at: '' },
        ],
      },
    );

    expect(data.signalsByDate['2026-08-01'].assignedTasks.map((item) => item.id)).toEqual(['moved']);
    expect(data.signalsByDate['2026-08-03'].carryoverCount).toBe(1);
    expect(data.signalsByDate['2026-08-04'].carryoverCount).toBe(0);
    expect(data.signalsByDate['2026-08-05'].assignedTasks.map((item) => item.id)).toEqual(['moved']);
    expect(data.signalsByDate['2026-08-03'].hasJournal).toBe(true);
    expect(data.signalsByDate['2026-08-04'].hasReminder).toBe(true);
  });

  it('does not fabricate a task before it was created when no assignment event exists', () => {
    const laterTask = task({ id: 'later', task_date: '2026-08-03', created_at: '2026-08-03T12:00:00.000Z' });
    const data = createCalendarRangeData(
      { startDateKey: '2026-08-01', endDateKey: '2026-08-03', timeZone: 'UTC', failureThreshold: 65 },
      { habits: [], completions: [], dayTasks: [laterTask], assignmentEvents: [], journalDates: [], reminderDates: [] },
    );
    expect(data.signalsByDate['2026-08-01'].assignedTasks).toEqual([]);
    expect(data.signalsByDate['2026-08-03'].assignedTasks.map((item) => item.id)).toEqual(['later']);
  });

  it('uses profile-local reminder boundaries across positive and negative UTC offsets', () => {
    expect(reminderDateKeys(['2026-08-02T17:00:00.000Z'], '2026-08-03', '2026-08-03', 'Asia/Bangkok')).toEqual(['2026-08-03']);
    expect(reminderDateKeys(['2026-08-03T03:00:00.000Z'], '2026-08-02', '2026-08-02', 'America/Los_Angeles')).toEqual(['2026-08-02']);
  });
});

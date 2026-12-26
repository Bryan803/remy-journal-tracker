import { describe, expect, it } from 'vitest';
import { createCalendarRangeData, reminderDateKeys } from '@/lib/calendar-range';
import type { DayTask, DayTaskAssignmentEvent, DayTaskState, Habit } from '@/types/database';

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

/** The task buckets computed the slow way: every event and state is scanned for every task on every day. */
function scannedTaskSignals(dayKeys: string[], tasks: DayTask[], events: DayTaskAssignmentEvent[], states: DayTaskState[]) {
  return Object.fromEntries(dayKeys.map((day) => {
    const resolved = tasks.flatMap((item) => {
      const event = events.filter((e) => e.task_id === item.id && e.effective_at.slice(0, 10) <= day).sort((a, b) => b.effective_at.localeCompare(a.effective_at))[0];
      const assigned = event?.assigned_date ?? (item.created_at.slice(0, 10) <= day ? item.task_date : undefined);
      if (!assigned) return [];
      const latest = states.filter((s) => s.task_id === item.id && s.state_date <= day).sort((a, b) => b.state_date.localeCompare(a.state_date) || b.updated_at.localeCompare(a.updated_at))[0];
      return [{
        ...item, task_date: assigned,
        current_value: item.type === 'track' ? latest?.current_value ?? 0 : null,
        completed_time: item.type === 'time' ? latest?.completed_time ?? null : null,
        submitted_at: latest?.submitted_at ?? null, completed_at: latest?.completed_at ?? null, state_date: latest?.state_date, note: latest ? latest.note : null,
      }];
    });
    const done = (t: (typeof resolved)[number]) => (t.type === 'track' ? (t.current_value ?? 0) >= (t.target_value ?? 1) : t.type === 'time' ? Boolean(t.completed_time) : Boolean(t.completed_at))
      && (t.state_date ?? t.completed_at?.slice(0, 10) ?? t.task_date) <= day;
    return [day, { assignedTasks: resolved.filter((t) => t.task_date === day), carryoverTasks: resolved.filter((t) => t.task_date < day && !done(t)) }];
  }));
}

describe('calendar range task histories', () => {
  it('buckets interleaved histories the same way as scanning them all for every day', () => {
    const event = (id: string, task_id: string, assigned_date: string, effective_at: string): DayTaskAssignmentEvent => ({ id, task_id, user_id: 'user-1', assigned_date, effective_at, created_at: '' });
    const state = (id: string, task_id: string, state_date: string, updated_at: string, extra: Partial<DayTaskState> = {}): DayTaskState => ({ id, task_id, user_id: 'user-1', state_date, current_value: null, completed_time: null, submitted_at: null, completed_at: null, created_at: '', updated_at, ...extra });
    const tasks = [
      task({ id: 'moved', task_date: '2026-08-06' }),
      task({ id: 'tracked', type: 'track', target_value: 3, task_date: '2026-08-02', created_at: '2026-08-02T01:00:00.000Z' }),
      task({ id: 'timed', type: 'time', task_date: '2026-08-03' }),
      task({ id: 'bare', task_date: '2026-08-04', created_at: '2026-08-04T01:00:00.000Z' }),
    ];
    const events = [
      event('a', 'moved', '2026-08-06', '2026-08-05T09:00:00.000Z'),
      event('b', 'tracked', '2026-08-02', '2026-08-02T01:00:00.000Z'),
      event('c', 'moved', '2026-08-02', '2026-08-01T01:00:00.000Z'),
      event('d', 'timed', '2026-08-05', '2026-08-04T01:00:00.000Z'),
      event('e', 'timed', '2026-08-07', '2026-08-04T01:00:00.000Z'),
    ];
    const states = [
      state('s1', 'tracked', '2026-08-03', '2026-08-03T10:00:00.000Z', { current_value: 3 }),
      state('s2', 'moved', '2026-08-06', '2026-08-06T10:00:00.000Z', { completed_at: '2026-08-06T10:00:00.000Z' }),
      state('s3', 'tracked', '2026-08-03', '2026-08-03T11:00:00.000Z', { current_value: 1, note: 'later tie' }),
      state('s4', 'tracked', '2026-08-05', '2026-08-05T08:00:00.000Z', { current_value: 4 }),
      state('s5', 'timed', '2026-08-02', '2026-08-02T08:00:00.000Z', { completed_time: '07:00' }),
    ];
    const data = createCalendarRangeData(
      { startDateKey: '2026-07-31', endDateKey: '2026-08-08', timeZone: 'UTC', failureThreshold: 65 },
      { habits: [], completions: [], dayTasks: tasks, dayTaskStates: states, assignmentEvents: events, journalDates: [], reminderDates: [] },
    );
    const actual = Object.fromEntries(Object.entries(data.signalsByDate).map(([day, { assignedTasks, carryoverTasks }]) => [day, { assignedTasks, carryoverTasks }]));
    expect(actual).toEqual(scannedTaskSignals(Object.keys(data.signalsByDate), tasks, events, states));
    expect(data.signalsByDate['2026-07-31'].assignedTasks).toEqual([]);
  });
});

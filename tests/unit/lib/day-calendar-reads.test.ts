import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ tables: {} as Record<string, Record<string, unknown>[]> }));

// Applies the filters on flat columns and, like the API, never returns more than 1000 rows at once.
function query(table: string) {
  const filters: ((row: Record<string, unknown>) => boolean)[] = [];
  let window: [number, number] = [0, 999];
  const where = (column: string, test: (value: string) => boolean) => {
    if (!column.includes('.')) filters.push((row) => row[column] === undefined || test(row[column] as string));
    return builder;
  };
  const rows = () => (mocks.tables[table] ?? []).filter((row) => filters.every((keep) => keep(row))).slice(window[0], Math.min(window[1] + 1, window[0] + 1000));
  const builder = {
    select: () => builder,
    order: () => builder,
    eq: (column: string, expected: unknown) => where(column, (value) => value === expected),
    gte: (column: string, bound: string) => where(column, (value) => value >= bound),
    lte: (column: string, bound: string) => where(column, (value) => value <= bound),
    lt: (column: string, bound: string) => where(column, (value) => value < bound),
    range: (from: number, to: number) => { window = [from, to]; return builder; },
    maybeSingle: async () => ({ data: rows()[0] ?? null, error: null }),
    then: (resolve: (value: unknown) => void) => resolve({ data: rows(), error: null }),
  };
  return builder;
}
const client = { auth: { getClaims: async () => ({ data: { claims: { sub: 'owner' } } }) }, from: query };

vi.mock('next/navigation', () => ({ redirect: vi.fn() }));
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => client }));
vi.mock('@/lib/privacy', () => ({ isPrivacyUnlocked: async () => false }));
vi.mock('@/lib/auth/current', () => ({ getCurrentProfile: async () => ({ data: { timezone: 'UTC' } }), loadProfileForUser: async () => ({ data: { timezone: 'UTC' } }) }));

import { loadCalendarRangeForUser } from '@/lib/calendar-loader';
import { loadDayDetail } from '@/lib/day-detail';

const owned = { user_id: 'owner' };
const filler = 1000;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-11-30T03:00:00.000Z'));
  const task = { ...owned, id: 'task', name: 'Plan', task_date: '2026-11-01', type: 'yes_no', created_at: '2026-10-01T00:00:00Z' };
  const state = (id: string, task_id: string, state_date: string, completed_at: string | null) => ({ ...owned, id, task_id, state_date, completed_at, updated_at: '' });
  const event = (id: string, task_id: string, assigned_date: string, effective_at: string) => ({ ...owned, id, task_id, assigned_date, effective_at });
  mocks.tables = {
    habits: [{ ...owned, id: 'run', name: 'Run', is_active: true, is_private: false, schedule_type: 'daily', schedule_config: {}, created_at: '2026-10-01T00:00:00Z' }],
    habit_completions: [
      ...Array.from({ length: filler }, (_, index) => ({ id: `old-${index}`, habit_id: `gone-${index}`, completed_date: '2026-11-25', completed: true })),
      { id: 'last', habit_id: 'run', completed_date: '2026-11-25', completed: true },
    ],
    day_tasks: [...Array.from({ length: filler }, (_, index) => ({ ...task, id: `other-${index}`, created_at: '2026-12-01T00:00:00Z' })), task],
    day_task_states: [...Array.from({ length: filler }, (_, index) => state(`s-${index}`, 'nothing', '2026-10-01', null)), state('done', 'task', '2026-11-25', '2026-11-25T10:00:00Z')],
    day_task_assignment_events: [...Array.from({ length: filler }, (_, index) => event(`e-${index}`, 'nothing', '2026-10-01', '2026-10-01T00:00:00Z')), event('move', 'task', '2026-11-25', '2026-11-20T00:00:00Z')],
  };
});

afterEach(() => { vi.useRealTimers(); });

describe('history longer than one API page', () => {
  it('reaches the calendar', async () => {
    const data = await loadCalendarRangeForUser({ supabase: client as never, userId: 'owner', startDateKey: '2026-11-23', endDateKey: '2026-11-29' });
    expect(data.completions.map((row) => row.id)).toEqual(['last']);
    const assigned = data.signalsByDate['2026-11-25'].assignedTasks;
    expect(assigned.map((row) => [row.id, row.completed_at])).toEqual([['task', '2026-11-25T10:00:00Z']]);
  });

  it('reaches the day view', async () => {
    const detail = await loadDayDetail('2026-11-25');
    expect(detail.completions.map((row) => row.id)).toEqual(['last']);
    expect(detail.assignedTasks.map((row) => [row.id, row.completed_at])).toEqual([['task', '2026-11-25T10:00:00Z']]);
    expect(detail.progress).toMatchObject({ scheduled: 2, completed: 2 });
  });
});

it('leaves archived habits out of Home, the calendar and the day view', async () => {
  mocks.tables.habits[0].is_active = false;
  const data = await loadCalendarRangeForUser({ supabase: client as never, userId: 'owner', startDateKey: '2026-11-23', endDateKey: '2026-11-29' });
  expect([data.habits, data.completions]).toEqual([[], []]);
  const detail = await loadDayDetail('2026-11-25');
  expect([detail.habits, detail.completions]).toEqual([[], []]);
});

it('never leaks a locked private habit through a one-off block or a done entry', async () => {
  mocks.tables.habits[0].is_private = true;
  mocks.tables.planner_blocks = [{ user_id: 'owner', habit_id: 'run', start_date: '2026-11-25', is_enabled: true, is_one_off: true }];
  const data = await loadCalendarRangeForUser({ supabase: client as never, userId: 'owner', startDateKey: '2026-11-23', endDateKey: '2026-11-29' });
  expect([data.habits, data.completions, data.plannedHabitIdsByDate]).toEqual([[], [], {}]);
  const detail = await loadDayDetail('2026-11-25');
  expect([detail.habits, detail.completions, detail.plannedHabitIds]).toEqual([[], [], []]);
});

it('exposes visible enabled one-offs and lists off-day habits without increasing the undone score', async () => {
  Object.assign(mocks.tables.habits[0], { schedule_type: 'specific_days', schedule_config: { days: [1] } });
  const block = { user_id: 'owner', habit_id: 'run', start_date: '2026-11-24', is_enabled: true, is_one_off: true };
  mocks.tables.planner_blocks = [block, { ...block }, { ...block, habit_id: 'hidden' }, { ...block, habit_id: 'disabled', is_enabled: false }];
  const data = await loadCalendarRangeForUser({ supabase: client as never, userId: 'owner', startDateKey: '2026-11-23', endDateKey: '2026-11-29' });
  expect(data.plannedHabitIdsByDate).toEqual({ '2026-11-24': ['run'] });
  const detail = await loadDayDetail('2026-11-24');
  expect(detail.plannedHabitIds).toEqual(['run']);
  expect(detail.habits.map((habit) => habit.id)).toEqual(['run']);
  expect(detail.progress).toMatchObject({ habitsScheduled: 0, habitsCompleted: 0 });
  mocks.tables.habit_completions = [{ habit_id: 'run', completed_date: '2026-11-24', completed: true }];
  expect((await loadDayDetail('2026-11-24')).progress).toMatchObject({ habitsScheduled: 1, habitsCompleted: 1 });
  mocks.tables.planner_blocks = [{ ...block, start_date: '2026-11-23' }];
  const due = await loadDayDetail('2026-11-23');
  expect(due.habits.map((habit) => habit.id)).toEqual(['run']);
  expect(due.plannedHabitIds).toEqual(['run']);
});

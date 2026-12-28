import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ history: vi.fn(), breaks: vi.fn(), profile: vi.fn(), tables: {} as Record<string, unknown> }));
// A chainable query stand-in: every builder call returns itself; awaiting it yields the table's rows.
const query = (table: string): unknown => {
  const builder: Record<string | symbol, unknown> = new Proxy({}, {
    get: (_, prop) => prop === 'then'
      ? (resolve: (value: unknown) => void) => resolve({ data: mocks.tables[table] ?? [], error: null })
      : () => builder,
  });
  return builder;
};
const client = { auth: { getClaims: async () => ({ data: { claims: { sub: 'owner' } } }) }, from: query };
vi.mock('next/navigation', () => ({ redirect: vi.fn() }));
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => client }));
vi.mock('@/lib/privacy', () => ({ isPrivacyUnlocked: async () => false }));
vi.mock('@/lib/auth/current', () => ({ getCurrentProfile: mocks.profile }));
vi.mock('@/lib/habits/lateness-history', () => ({ loadHabitLatenessHistory: mocks.history }));
vi.mock('@/lib/breaks/server', () => ({ breakLookbackStart: () => '2025-10-26', loadUserBreaks: mocks.breaks }));

import { loadDayDetail } from '@/lib/day-detail';

const entry = (habit_id: string) => ({ id: habit_id, habit_id, completed_date: '2026-11-29', completed: true, value: null, input_text: null, input_image_url: null, completed_late: false, created_at: '' });

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-11-30T03:00:00.000Z'));
  mocks.profile.mockResolvedValue({ data: { timezone: 'UTC' } });
  mocks.breaks.mockResolvedValue({ breaks: [], days: new Set() });
  mocks.tables = { habits: [{ id: 'run', user_id: 'owner', name: 'Run', schedule_type: 'daily', schedule_config: {}, created_at: '2026-11-01T00:00:00Z', categories: null }], journal_entries: null };
});

describe('loadDayDetail lateness history', () => {
  it('reads the history as of today and keeps only the listed habits', async () => {
    mocks.history.mockResolvedValue([entry('run'), entry('private-habit')]);
    const detail = await loadDayDetail('2026-11-25');
    expect(mocks.history).toHaveBeenCalledWith(client, 'owner', '2026-11-30');
    expect(detail.lateHistory?.map((row) => row.habit_id)).toEqual(['run']);
  });

  it('passes a failed read through as undefined', async () => {
    mocks.history.mockResolvedValue(undefined);
    expect((await loadDayDetail('2026-11-30')).lateHistory).toBeUndefined();
  });
});

describe('loadDayDetail habits and completions', () => {
  const habit = (id: string, extra: object = {}) => ({ id, user_id: 'owner', name: id, schedule_type: 'daily', schedule_config: {}, created_at: '2026-11-01T00:00:00Z', categories: null, ...extra });

  it('never returns completions of habits the view does not list', async () => {
    mocks.history.mockResolvedValue([]);
    mocks.tables.habit_completions = [entry('run'), { ...entry('private-habit'), input_text: 'private text', note: 'private note' }];
    const detail = await loadDayDetail('2026-11-29');
    expect(detail.completions.map((row) => row.habit_id)).toEqual(['run']);
    expect(JSON.stringify(detail)).not.toContain('private');
  });

  it('lists weekly habits with their week of completions without adding them to the daily score', async () => {
    mocks.history.mockResolvedValue([]);
    mocks.tables.habits = [habit('swim', { schedule_type: 'times_per_week', schedule_config: { times: 3 } })];
    mocks.tables.habit_completions = [{ ...entry('swim'), completed_date: '2026-11-24' }];
    const detail = await loadDayDetail('2026-11-26');
    expect(detail.habits.map((item) => item.id)).toEqual(['swim']);
    expect(detail.completions.map((row) => row.completed_date)).toEqual(['2026-11-24']);
    expect(detail.progress).toMatchObject({ habitsScheduled: 0, habitsCompleted: 0 });
  });
});


it('includes an off-day done habit without a planned tag id', async () => {
  mocks.tables.habits = [{ id: 'run', name: 'Run', type: 'yes_no', schedule_type: 'specific_days', schedule_config: { days: [1] }, created_at: '2026-11-01T00:00:00Z', categories: null }];
  mocks.tables.habit_completions = [entry('run')];
  const detail = await loadDayDetail('2026-11-29');
  expect(detail.habits.map((habit) => habit.id)).toEqual(['run']);
  expect(detail.plannedHabitIds).toEqual([]);
  expect(detail.progress).toMatchObject({ habitsScheduled: 1, habitsCompleted: 1 });
});

it('passes planned available weekly habits to the shared badge logic', async () => {
  mocks.tables.habits = [{ id: 'run', name: 'Run', type: 'yes_no', schedule_type: 'times_per_week', schedule_config: { times: 1 }, created_at: '2026-11-01T00:00:00Z', categories: null }];
  mocks.tables.planner_blocks = [{ habit_id: 'run' }];
  mocks.tables.habit_completions = [{ ...entry('run'), completed_date: '2026-11-24' }];
  const detail = await loadDayDetail('2026-11-26');
  expect(detail.plannedHabitIds).toEqual(['run']);
});

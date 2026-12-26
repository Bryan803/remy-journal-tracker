import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Habit, HabitCompletion } from '@/types/database';

const mocks = vi.hoisted(() => ({
  claims: vi.fn(), profile: vi.fn(), history: vi.fn(), breaks: vi.fn(),
  redirect: vi.fn((path: string) => { throw new Error(`redirect:${path}`); }),
  tables: {} as Record<string, unknown[]>,
  queried: [] as string[],
}));
// A chainable query stand-in: every builder call returns itself; awaiting it yields the table's rows, narrowed by is_active.
const query = (table: string): unknown => {
  let rows = mocks.tables[table] ?? [];
  const builder: Record<string | symbol, unknown> = new Proxy({}, {
    get: (_, prop) => prop === 'then'
      ? (resolve: (value: unknown) => void) => resolve({ data: rows, error: null })
      : (column: unknown, value: unknown) => {
        if (prop === 'eq' && column === 'is_active') rows = rows.filter((row) => (row as Habit).is_active === value);
        return builder;
      },
  });
  return builder;
};
const client = { from: (table: string) => { mocks.queried.push(table); return query(table); } };
vi.mock('next/navigation', () => ({ redirect: mocks.redirect, useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock('@/lib/auth/current', () => ({ getCurrentUserClaims: mocks.claims, getCurrentProfile: mocks.profile }));
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => client }));
vi.mock('@/lib/server-timing', () => ({ withServerTimingPage: (_: string, page: unknown) => page }));
vi.mock('@/lib/habits/lateness-history', () => ({ loadHabitLatenessHistory: mocks.history }));
vi.mock('@/lib/breaks/server', () => ({ loadUserBreaks: mocks.breaks }));
vi.mock('@/actions/habits', () => ({ setHabitsArchived: vi.fn() }));

import HabitsPage from '@/app/habits/page';
import { HabitList } from '@/components/habits';

const TODAY = '2026-11-30';
const habit = (id: string, name: string): Habit & { categories: null } => ({ id, user_id: 'owner', category_id: null, categories: null, name, description: null, type: 'yes_no', target_value: null, target_unit: null, schedule_type: 'daily', schedule_config: {}, is_active: true, carry_over: false, created_at: '2026-11-01T00:00:00Z', updated_at: '' });
const done = (habitId: string, date: string): HabitCompletion => ({ id: `${habitId}:${date}`, habit_id: habitId, completed_date: date, completed: true, value: null, input_text: null, input_image_url: null, completed_late: false, created_at: '' });

beforeEach(() => {
  vi.clearAllMocks();
  mocks.queried.length = 0;
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-11-30T03:00:00.000Z'));
  mocks.claims.mockResolvedValue({ data: { claims: { sub: 'owner' } }, error: null });
  mocks.profile.mockResolvedValue({ data: { timezone: 'Asia/Jakarta' }, error: null });
  mocks.breaks.mockResolvedValue({ breaks: [], days: new Set() });
  mocks.tables = { categories: [], habits: [habit('run', 'Run'), habit('read', 'Read')], habit_completions: [] };
});

describe('Habits page streaks', () => {
  it('reads the bounded history once, in the same wave, and shows the current streak chip', async () => {
    mocks.history.mockResolvedValue([done('run', '2026-11-27'), done('run', '2026-11-28'), done('run', '2026-11-29'), done('read', '2026-11-29')]);
    render(await HabitsPage({ searchParams: Promise.resolve({}) }));
    expect(mocks.history).toHaveBeenCalledTimes(1);
    expect(mocks.history).toHaveBeenCalledWith(client, 'owner', TODAY);
    expect(mocks.breaks).toHaveBeenCalledWith(client, 'owner', '2026-09-28', TODAY);
    // Run: three on-time days, today still open. Read: a single day, below the chip's minimum of 2.
    expect(screen.getByRole('img', { name: '3-day streak' })).toHaveTextContent('🔥 3');
    expect(screen.getAllByRole('img')).toHaveLength(1);
  });

  it('keeps completions of habits it does not show out of the page data', async () => {
    mocks.history.mockResolvedValue([]);
    mocks.tables.habit_completions = [done('run', TODAY), { ...done('hidden', TODAY), note: 'secret note', input_text: 'secret text' }];
    const page = await HabitsPage({ searchParams: Promise.resolve({}) });
    // The props handed to the list are what gets sent to the browser.
    const list = [page.props.children].flat().find((child) => child.type === HabitList);
    expect(list.props.completions.map((completion: HabitCompletion) => completion.habit_id)).toEqual(['run']);
    expect(JSON.stringify(list.props)).not.toContain('secret');
  });

  it('shows no chips when the history read fails', async () => {
    mocks.history.mockResolvedValue(undefined);
    render(await HabitsPage({ searchParams: Promise.resolve({}) }));
    expect(screen.getByText('Run')).toBeInTheDocument();
    expect(screen.queryByRole('img', { name: /streak/ })).toBeNull();
  });
});

describe('Habits page archive', () => {
  beforeEach(() => {
    mocks.history.mockResolvedValue([]);
    mocks.tables.habits = [habit('run', 'Run'), { ...habit('swim', 'Swim'), is_active: false }];
  });

  it('leaves archived habits out of the list and its count, and links to them', async () => {
    render(await HabitsPage({ searchParams: Promise.resolve({}) }));
    expect(screen.getByText('Run')).toBeInTheDocument();
    expect(screen.queryByText('Swim')).not.toBeInTheDocument();
    expect(screen.getByText('1 habit')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Archived 1' })).toBeInTheDocument();
  });

  it('lists only the archived habits under Archived', async () => {
    render(await HabitsPage({ searchParams: Promise.resolve({ category: 'archived' }) }));
    expect(screen.getByText('Swim')).toBeInTheDocument();
    expect(screen.queryByText('Run')).not.toBeInTheDocument();
  });
});

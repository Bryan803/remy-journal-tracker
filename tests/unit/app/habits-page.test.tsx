import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Habit, HabitCompletion } from '@/types/database';

const mocks = vi.hoisted(() => ({
  claims: vi.fn(), profile: vi.fn(), history: vi.fn(), breaks: vi.fn(),
  redirect: vi.fn((path: string) => { throw new Error(`redirect:${path}`); }),
  tables: {} as Record<string, unknown[]>,
  queried: [] as string[],
}));
// A chainable query stand-in: every builder call returns itself; awaiting it yields the table's rows.
const query = (table: string): unknown => {
  const builder: Record<string | symbol, unknown> = new Proxy({}, {
    get: (_, prop) => prop === 'then'
      ? (resolve: (value: unknown) => void) => resolve({ data: mocks.tables[table] ?? [], error: null })
      : () => builder,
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
vi.mock('@/actions/habits', () => ({ deleteHabits: vi.fn() }));

import HabitsPage from '@/app/habits/page';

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

  it('shows no chips when the history read fails', async () => {
    mocks.history.mockResolvedValue(undefined);
    render(await HabitsPage({ searchParams: Promise.resolve({}) }));
    expect(screen.getByText('Run')).toBeInTheDocument();
    expect(screen.queryByRole('img', { name: /streak/ })).toBeNull();
  });
});

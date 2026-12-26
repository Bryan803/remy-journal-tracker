import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Habit, HabitCompletion } from '@/types/database';

const mocks = vi.hoisted(() => ({ habits: [] as unknown[], completions: [] as unknown[] }));
const query = (rows: unknown[]): unknown => {
  const builder: unknown = new Proxy({}, {
    get: (_, prop) => prop === 'then' ? (resolve: (value: unknown) => void) => resolve({ data: rows, error: null }) : () => builder,
  });
  return builder;
};
vi.mock('next/navigation', () => ({ redirect: vi.fn(), notFound: vi.fn(), useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }) }));
vi.mock('@/lib/auth/current', () => ({
  getCurrentUserClaims: async () => ({ data: { claims: { sub: 'owner' } }, error: null }),
  getCurrentProfile: async () => ({ data: { timezone: 'UTC' }, error: null }),
}));
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => ({ from: (table: string) => query(table === 'habits' ? mocks.habits : []) }) }));
vi.mock('@/lib/server-timing', () => ({ withServerTimingPage: (_: string, page: unknown) => page }));
vi.mock('@/lib/privacy', () => ({ isPrivacyUnlocked: async () => false }));
vi.mock('@/lib/breaks/server', () => ({ breakLookbackStart: () => '2026-01-01', loadUserBreaks: async () => ({ breaks: [], days: new Set() }) }));
vi.mock('@/lib/stats/completion-reads', () => ({
  loadStatisticsCompletions: async () => ({ data: mocks.completions, error: null }),
  loadHabitEntryLog: async () => ({ data: mocks.completions, error: null }),
}));
vi.mock('@/actions/habits', () => ({ setHabitsArchived: vi.fn(), getHabitById: async () => ({ data: mocks.habits[0], error: null }) }));

import HabitDetailPage from '@/app/habits/[id]/page';
import StatsPage from '@/app/stats/page';

const done = (date: string): HabitCompletion => ({ id: date, habit_id: 'swim', completed_date: date, completed: true, value: null, input_text: null, input_image_url: null, completed_late: false, created_at: '' });
const swim = {
  id: 'swim', user_id: 'owner', category_id: null, categories: null, name: 'Swim', description: null, type: 'yes_no', target_value: null, target_unit: null,
  schedule_type: 'daily', schedule_config: {}, is_active: false, carry_over: false, created_at: '2026-10-28T00:00:00Z', updated_at: '2026-10-30T09:00:00Z',
} satisfies Habit & { categories: null };

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-26T12:00:00Z'));
  mocks.completions = [done('2026-10-30'), done('2026-10-29'), done('2026-10-28')];
  mocks.habits = [{ ...swim, habit_completions: mocks.completions }, { ...swim, id: 'run', name: 'Run', is_active: true }];
});

describe('an archived habit', () => {
  it('shows its numbers as of the day it was archived, with Restore and nothing to log', async () => {
    render(await HabitDetailPage({ params: Promise.resolve({ id: 'swim' }) }));
    expect(screen.getByText('Archived')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Restore' })).toBeInTheDocument();
    expect(screen.queryByText("Today's Progress")).not.toBeInTheDocument();
    expect(screen.getByText('100%')).toBeInTheDocument();
    expect(screen.getByText('3/3 scheduled')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'View habit statistics' })).toHaveAttribute('href', '/stats?scope=habit:swim&range=custom&start=2026-09-30&end=2026-10-30');
  });

  it('is in Statistics only when opened from its own page', async () => {
    const open = async (scope?: string) => (await StatsPage({ searchParams: Promise.resolve({ scope }) })).props;
    const own = await open('habit:swim');
    expect(own.model.scope).toEqual({ kind: 'habit', id: 'swim' });
    expect(own.habitEntryLog.entries).toHaveLength(3);
    const all = await open();
    expect(all.habits.map((habit: Habit) => habit.id)).toEqual(['run']);
  });
});

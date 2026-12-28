import { beforeEach, describe, expect, it, vi } from 'vitest';
import { recordCompletion, updateHabitCompletionNote } from '@/lib/habits/completions';
import { revalidatePath } from 'next/cache';

const mocks = vi.hoisted(() => ({ claims: vi.fn(), from: vi.fn(), upsert: vi.fn(), filters: [] as { table: string; column: string; value: unknown }[], habitExists: true, habit: {} as Record<string, unknown>, timezone: 'UTC' }));
vi.mock('server-only', () => ({}));
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => ({ auth: { getClaims: mocks.claims }, from: mocks.from }) }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));

beforeEach(() => {
  vi.clearAllMocks(); mocks.filters.length = 0; mocks.habitExists = true; mocks.habit = {}; mocks.timezone = 'UTC';
  mocks.claims.mockResolvedValue({ data: { claims: { sub: 'verified-owner' } }, error: null });
  mocks.from.mockImplementation((table: string) => {
    const query = {
      select: vi.fn(() => query),
      eq: vi.fn((column: string, value: unknown) => { mocks.filters.push({ table, column, value }); return query; }),
      maybeSingle: vi.fn(async () => ({ data: table === 'habits' ? mocks.habitExists ? { id: 'habit', user_id: 'verified-owner', type: 'yes_no', schedule_type: 'daily', schedule_config: {}, created_at: '2024-01-01T00:00:00Z', ...mocks.habit } : null : { timezone: mocks.timezone }, error: null })),
      upsert: mocks.upsert,
    };
    return query;
  });
  mocks.upsert.mockReturnValue({ select: () => ({ single: async () => ({ data: { id: 'completion', habit_id: 'habit', completed_date: '2026-08-03', completed: true }, error: null }) }) });
});

describe('completion save ownership and cache freshness', () => {
  it('accepts an off-day completion and note, and clears a stale late flag', async () => {
    mocks.habit = { schedule_type: 'specific_days', schedule_config: { days: [1] }, carry_over: true };
    expect((await recordCompletion({ habitId: 'habit', dateKey: '2026-08-04', completed: true })).error).toBeNull();
    expect(mocks.upsert).toHaveBeenCalledWith(expect.objectContaining({ completed_late: false }), expect.anything());
    expect((await updateHabitCompletionNote('habit', '2026-08-04', 'Optional')).error).toBeNull();
  });
  it('refuses dates before the profile-local first day and future dates for saves and notes', async () => {
    mocks.timezone = 'Pacific/Kiritimati';
    mocks.habit = { created_at: '2026-08-03T23:30:00Z' };
    for (const dateKey of ['2026-08-03', '2099-01-01']) {
      expect((await recordCompletion({ habitId: 'habit', dateKey, completed: true })).error).toBeTruthy();
      expect((await updateHabitCompletionNote('habit', dateKey, 'No')).error).toBeTruthy();
    }
    expect(mocks.upsert).not.toHaveBeenCalled();
  });
  it('rejects expired verified claims without writing, even when a subject was returned', async () => {
    mocks.claims.mockResolvedValue({ data: { claims: { sub: 'verified-owner' } }, error: new Error('expired') });
    const result = await recordCompletion({ habitId: 'habit', dateKey: '2026-08-03', completed: true });
    expect(result.error).toBeTruthy(); expect(mocks.upsert).not.toHaveBeenCalled(); expect(revalidatePath).not.toHaveBeenCalled();
  });

  it('rejects a foreign habit and ignores an extra client-supplied owner', async () => {
    mocks.habitExists = false;
    const result = await recordCompletion({ habitId: 'habit', dateKey: '2026-08-03', completed: true, userId: 'victim' } as Parameters<typeof recordCompletion>[0]);
    expect(result.error).toBeTruthy(); expect(mocks.upsert).not.toHaveBeenCalled();
    expect(mocks.filters).toContainEqual({ table: 'habits', column: 'user_id', value: 'verified-owner' });
    expect(mocks.filters.some(filter => filter.value === 'victim')).toBe(false);
  });

  it('invalidates views that display a successful habit save before a cached revisit', async () => {
    const result = await recordCompletion({ habitId: 'habit', dateKey: '2026-08-03', completed: true });
    expect(result.error).toBeNull(); expect(mocks.upsert).toHaveBeenCalled();
    const paths = vi.mocked(revalidatePath).mock.calls.map(call => call[0]);
    expect(paths).toEqual(expect.arrayContaining(['/', '/habits', '/planner', '/stats']));
    expect(paths.includes('/day/2026-08-03') || paths.includes('/day/[date]')).toBe(true);
  });
});

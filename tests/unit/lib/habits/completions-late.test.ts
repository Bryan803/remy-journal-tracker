import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { recordCompletion } from '@/lib/habits/completions';

// "Now" is Wednesday 2026-08-26 in UTC; the habit is due Mondays, so Monday 2026-08-24 is the carried day.
const MON = '2026-08-24';
const mocks = vi.hoisted(() => ({
  habit: null as Record<string, unknown> | null,
  breaks: [] as { id: string; start_date: string; end_date: string }[],
  breaksError: null as { message: string } | null,
  existing: null as Record<string, unknown> | null,
  upsert: vi.fn(),
  filters: [] as { table: string; column: string; value: unknown }[],
}));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    auth: { getClaims: async () => ({ data: { claims: { sub: 'owner' } }, error: null }) },
    from: (table: string) => {
      const query: any = {
        select: () => query, order: () => query, lte: () => query, gte: () => query,
        eq: (column: string, value: unknown) => { mocks.filters.push({ table, column, value }); return query; },
        maybeSingle: async () => ({ data: table === 'habits' ? mocks.habit : table === 'habit_completions' ? mocks.existing : { timezone: 'UTC' }, error: null }),
        range: async () => ({ data: mocks.breaksError ? null : mocks.breaks, error: mocks.breaksError }),
        upsert: (row: Record<string, unknown>) => { mocks.upsert(row); return { select: () => ({ single: async () => ({ data: { id: 'c', ...row }, error: null }) }) }; },
      };
      return query;
    },
  }),
}));

const baseHabit = { id: 'habit', user_id: 'owner', type: 'yes_no', schedule_type: 'specific_days', schedule_config: { days: [1] }, carry_over: true, created_at: '2026-08-01T00:00:00Z' };
const written = () => mocks.upsert.mock.calls.at(-1)?.[0] as Record<string, unknown>;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-08-26T12:00:00Z'));
  vi.clearAllMocks(); mocks.filters.length = 0;
  mocks.habit = { ...baseHabit }; mocks.breaks = []; mocks.breaksError = null; mocks.existing = null;
});
afterEach(() => { vi.useRealTimers(); });

describe('recordCompletion late path', () => {
  it('writes completed_late true for the carried day and keeps the ownership filter', async () => {
    const result = await recordCompletion({ habitId: 'habit', dateKey: MON, completed: true, late: true });
    expect(result.error).toBeNull();
    expect(written()).toMatchObject({ habit_id: 'habit', completed_date: MON, completed: true, completed_late: true });
    expect(mocks.filters).toContainEqual({ table: 'habits', column: 'user_id', value: 'owner' });
    expect(mocks.filters).toContainEqual({ table: 'user_breaks', column: 'user_id', value: 'owner' });
  });

  it('accepts re-recording or unticking an already late-done carried day', async () => {
    mocks.existing = { id: 'c', habit_id: 'habit', completed_date: MON, completed: true, completed_late: true };
    expect((await recordCompletion({ habitId: 'habit', dateKey: MON, completed: true, late: true })).error).toBeNull();
    expect(written()).toMatchObject({ completed_late: true });
    // Untick through the late path: stored as not late.
    expect((await recordCompletion({ habitId: 'habit', dateKey: MON, completed: false, late: true })).error).toBeNull();
    expect(written()).toMatchObject({ completed: false, completed_late: false });
  });

  it('writes completed_late true only when the late value is complete', async () => {
    mocks.habit = { ...baseHabit, type: 'count', target_value: 3 };
    await recordCompletion({ habitId: 'habit', dateKey: MON, completed: false, value: 2, late: true });
    expect(written()).toMatchObject({ value: 2, completed_late: false });
    await recordCompletion({ habitId: 'habit', dateKey: MON, completed: true, value: 3, late: true });
    expect(written()).toMatchObject({ value: 3, completed_late: true });
  });

  it('a normal re-record of a day that is not carried writes completed_late false', async () => {
    mocks.habit = { ...baseHabit, carry_over: false };
    await recordCompletion({ habitId: 'habit', dateKey: MON, completed: true });
    expect(written()).toMatchObject({ completed_late: false });
    await recordCompletion({ habitId: 'habit', dateKey: MON, completed: true, late: false });
    expect(written()).toMatchObject({ completed_late: false });
  });

  it('rejects a date that is not the carried day', async () => {
    mocks.habit = { ...baseHabit, schedule_config: { days: [1, 2] } };
    // Tuesday is the latest scheduled day, so Monday is no longer carried.
    const result = await recordCompletion({ habitId: 'habit', dateKey: MON, completed: true, late: true });
    expect(result.error?.message).toMatch(/carried/i);
    expect(mocks.upsert).not.toHaveBeenCalled();
    expect((await recordCompletion({ habitId: 'habit', dateKey: '2026-08-17', completed: true, late: true })).error).toBeTruthy();
    expect(mocks.upsert).not.toHaveBeenCalled();
  });

  it('rejects a habit without carry_over, and a daily habit', async () => {
    mocks.habit = { ...baseHabit, carry_over: false };
    expect((await recordCompletion({ habitId: 'habit', dateKey: MON, completed: true, late: true })).error?.message).toMatch(/carried/i);
    mocks.habit = { ...baseHabit, schedule_type: 'daily', schedule_config: {} };
    expect((await recordCompletion({ habitId: 'habit', dateKey: '2026-08-25', completed: true, late: true })).error).toBeTruthy();
    expect(mocks.upsert).not.toHaveBeenCalled();
  });

  it('rejects a future date and today', async () => {
    expect((await recordCompletion({ habitId: 'habit', dateKey: '2026-08-31', completed: true, late: true })).error).toBeTruthy();
    expect((await recordCompletion({ habitId: 'habit', dateKey: '2026-08-26', completed: true, late: true })).error).toBeTruthy();
    expect(mocks.upsert).not.toHaveBeenCalled();
  });

  it('rejects when M or today is a break day, or the break read fails', async () => {
    mocks.breaks = [{ id: 'b', start_date: MON, end_date: MON }];
    expect((await recordCompletion({ habitId: 'habit', dateKey: MON, completed: true, late: true })).error).toBeTruthy();
    mocks.breaks = [{ id: 'b', start_date: '2026-08-26', end_date: '2026-08-27' }];
    expect((await recordCompletion({ habitId: 'habit', dateKey: MON, completed: true, late: true })).error).toBeTruthy();
    mocks.breaks = []; mocks.breaksError = { message: 'down' };
    expect((await recordCompletion({ habitId: 'habit', dateKey: MON, completed: true, late: true })).error).toBeTruthy();
    expect(mocks.upsert).not.toHaveBeenCalled();
  });

  it('never flips an existing on-time done entry to late', async () => {
    mocks.existing = { id: 'c', habit_id: 'habit', completed_date: MON, completed: true, completed_late: false };
    expect((await recordCompletion({ habitId: 'habit', dateKey: MON, completed: true, late: true })).error?.message).toMatch(/on time/i);
    expect((await recordCompletion({ habitId: 'habit', dateKey: MON, completed: false, late: true })).error).toBeTruthy();
    expect(mocks.upsert).not.toHaveBeenCalled();
    expect(mocks.filters).toContainEqual({ table: 'habit_completions', column: 'completed_date', value: MON });
    // An existing incomplete entry (count 2 of 3) can still be finished late.
    mocks.habit = { ...baseHabit, type: 'count', target_value: 3 };
    mocks.existing = { id: 'c', habit_id: 'habit', completed_date: MON, completed: false, value: 2, completed_late: false };
    expect((await recordCompletion({ habitId: 'habit', dateKey: MON, completed: true, value: 3, late: true })).error).toBeNull();
    expect(written()).toMatchObject({ completed_late: true });
  });

  it('rejects a late write when today is itself a scheduled day (the carry window has closed)', async () => {
    // Mondays and Wednesdays: today (Wed) is due, Monday is still a loggable scheduled day, but not carried.
    mocks.habit = { ...baseHabit, schedule_config: { days: [1, 3] } };
    expect((await recordCompletion({ habitId: 'habit', dateKey: MON, completed: true, late: true })).error?.message).toMatch(/carried/i);
    // every_x_days: due 08-23 and 08-26 (today).
    mocks.habit = { ...baseHabit, schedule_type: 'every_x_days', schedule_config: { interval: 3, start_date: '2026-08-02' } };
    expect((await recordCompletion({ habitId: 'habit', dateKey: '2026-08-23', completed: true, late: true })).error?.message).toMatch(/carried/i);
    expect(mocks.upsert).not.toHaveBeenCalled();
    // The same day without late is an ordinary past edit.
    expect((await recordCompletion({ habitId: 'habit', dateKey: '2026-08-23', completed: true })).error).toBeNull();
  });

  it('rejects the previous Monday once today is the next scheduled Monday', async () => {
    vi.setSystemTime(new Date('2026-08-31T12:00:00Z'));
    expect((await recordCompletion({ habitId: 'habit', dateKey: MON, completed: true, late: true })).error?.message).toMatch(/carried/i);
    expect(mocks.upsert).not.toHaveBeenCalled();
  });

  it('rejects a foreign habit', async () => {
    mocks.habit = null;
    expect((await recordCompletion({ habitId: 'habit', dateKey: MON, completed: true, late: true })).error).toBeTruthy();
    expect(mocks.upsert).not.toHaveBeenCalled();
  });
});

describe('recordCompletion normal path (late not set)', () => {
  const tables = (table: string) => mocks.filters.some((filter) => filter.table === table);

  it('(a) editing an existing late entry keeps it late, even after carry_over was turned off', async () => {
    mocks.habit = { ...baseHabit, carry_over: false };
    mocks.existing = { id: 'c', habit_id: 'habit', completed_date: MON, completed: true, completed_late: true };
    expect((await recordCompletion({ habitId: 'habit', dateKey: MON, completed: true })).error).toBeNull();
    expect(written()).toMatchObject({ completed: true, completed_late: true });
    expect(tables('user_breaks')).toBe(false);
  });

  it('(b) completing the current carried day from another view counts as late', async () => {
    expect((await recordCompletion({ habitId: 'habit', dateKey: MON, completed: true })).error).toBeNull();
    expect(written()).toMatchObject({ completed_late: true });
    expect(tables('user_breaks')).toBe(true);
  });

  it('(b) skips the carried-day rule when M is a break day or the break read fails, without failing the save', async () => {
    mocks.breaks = [{ id: 'b', start_date: MON, end_date: MON }];
    expect((await recordCompletion({ habitId: 'habit', dateKey: MON, completed: true })).error).toBeNull();
    expect(written()).toMatchObject({ completed_late: false });
    mocks.breaks = []; mocks.breaksError = { message: 'down' };
    expect((await recordCompletion({ habitId: 'habit', dateKey: MON, completed: true })).error).toBeNull();
    expect(written()).toMatchObject({ completed_late: false });
    // A failed break read still keeps an existing late entry late (rule a).
    mocks.existing = { id: 'c', habit_id: 'habit', completed_date: MON, completed: true, completed_late: true };
    await recordCompletion({ habitId: 'habit', dateKey: MON, completed: true });
    expect(written()).toMatchObject({ completed_late: true });
  });

  it('(b) an entry already done on time on the carried day stays on time', async () => {
    mocks.habit = { ...baseHabit, type: 'count', target_value: 3 };
    mocks.existing = { id: 'c', habit_id: 'habit', completed_date: MON, completed: true, value: 3, completed_late: false };
    await recordCompletion({ habitId: 'habit', dateKey: MON, completed: true, value: 4 });
    expect(written()).toMatchObject({ value: 4, completed_late: false });
  });

  it('(c) an untick always writes false, even for a late entry', async () => {
    mocks.existing = { id: 'c', habit_id: 'habit', completed_date: MON, completed: true, completed_late: true };
    await recordCompletion({ habitId: 'habit', dateKey: MON, completed: false });
    expect(written()).toMatchObject({ completed: false, completed_late: false });
    mocks.habit = { ...baseHabit, type: 'count', target_value: 3 };
    await recordCompletion({ habitId: 'habit', dateKey: MON, completed: false, value: 2 });
    expect(written()).toMatchObject({ completed_late: false });
  });

  it('(d) other saves stay on time, and today\'s saves do no extra reads', async () => {
    // A backfill of a non-carry habit, and an older scheduled day of a carry habit.
    mocks.habit = { ...baseHabit, schedule_type: 'daily', schedule_config: {}, carry_over: false };
    await recordCompletion({ habitId: 'habit', dateKey: '2026-08-20', completed: true });
    expect(written()).toMatchObject({ completed_late: false });
    expect(tables('user_breaks')).toBe(false);
    mocks.habit = { ...baseHabit };
    await recordCompletion({ habitId: 'habit', dateKey: '2026-08-17', completed: true });
    expect(written()).toMatchObject({ completed_late: false });
    expect(tables('user_breaks')).toBe(false);
    mocks.filters.length = 0;
    mocks.habit = { ...baseHabit, schedule_type: 'daily', schedule_config: {}, carry_over: false };
    await recordCompletion({ habitId: 'habit', dateKey: '2026-08-26', completed: true });
    expect(written()).toMatchObject({ completed_late: false });
    expect(tables('habit_completions') || tables('user_breaks')).toBe(false);
  });
});

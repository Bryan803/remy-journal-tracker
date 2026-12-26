import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createHabit, updateHabit } from '@/actions/habits';

const mocks = vi.hoisted(() => ({ insert: vi.fn(), update: vi.fn() }));
vi.mock('@/lib/revalidate-views', () => ({ revalidateApp: vi.fn() }));
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: { id: 'user-1' } }, error: null }) },
    from: () => {
      const chain: any = {
        insert: (row: unknown) => { mocks.insert(row); return chain; },
        update: (row: unknown) => { mocks.update(row); return chain; },
        select: () => chain,
        eq: () => chain,
        single: async () => ({ data: { id: 'habit-1' }, error: null }),
      };
      return chain;
    },
  }),
}));

const base = { name: 'Water', type: 'count' as const, target_value: 3, schedule_type: 'daily' as const, schedule_config: {} };
/** What actually reaches the database: undefined fields are dropped from the JSON body. */
const updated = () => JSON.parse(JSON.stringify(mocks.update.mock.lastCall![0]));

beforeEach(() => vi.clearAllMocks());

describe('habit target and day rules', () => {
  it.each([
    ['count', 0], ['count', -1], ['count', null], ['count', Number.NaN], ['timed', 0], ['timed', Number.POSITIVE_INFINITY],
  ] as const)('refuses a %s habit with target %s', async (type, target_value) => {
    for (const result of [await createHabit({ ...base, type, target_value }), await updateHabit('habit-1', { type, target_value })]) {
      expect(result.error?.message).toBe('Enter a target greater than 0.');
    }
    expect(mocks.insert).not.toHaveBeenCalled();
    expect(mocks.update).not.toHaveBeenCalled();
  });

  it('accepts a positive decimal target and partial updates without a type or target', async () => {
    expect((await createHabit({ ...base, target_value: 0.5 })).error).toBeNull();
    expect((await updateHabit('habit-1', { name: 'Renamed' })).error).toBeNull();
    expect((await updateHabit('habit-1', { type: 'count' })).error).toBeNull();
  });

  it.each([[[]], [[7]], [[1.5]]])('refuses specific days %j', async (days) => {
    const params = { ...base, schedule_type: 'specific_days' as const, schedule_config: { days } };
    for (const result of [await createHabit(params), await updateHabit('habit-1', params)]) {
      expect(result.error?.message).toBe('Choose at least one day.');
    }
    expect(mocks.insert).not.toHaveBeenCalled();
    expect(mocks.update).not.toHaveBeenCalled();
  });
});

describe('habit partial updates', () => {
  it('leaves the target time alone when the type is not sent', async () => {
    await updateHabit('habit-1', { name: 'Wake up' });
    expect(updated()).not.toHaveProperty('target_time');
    await updateHabit('habit-1', { type: 'yes_no' });
    expect(updated().target_time).toBeNull();
  });

  it('clears the category on null and leaves it alone when omitted', async () => {
    await updateHabit('habit-1', { category_id: null });
    expect(updated().category_id).toBeNull();
    await updateHabit('habit-1', { name: 'Renamed' });
    expect(updated()).not.toHaveProperty('category_id');
  });
});

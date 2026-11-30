import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createHabit, updateHabit } from '@/actions/habits';
import type { ScheduleConfig, ScheduleType } from '@/types/database';

const mocks = vi.hoisted(() => ({ insert: vi.fn(), update: vi.fn(), stored: 'specific_days' as string, readFails: false, filters: [] as unknown[][] }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('@/lib/revalidate-views', () => ({ revalidateApp: vi.fn() }));
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: { id: 'user-1' } }, error: null }) },
    from: () => {
      const chain: any = {
        insert: (row: unknown) => { mocks.insert(row); return chain; },
        update: (row: unknown) => { mocks.update(row); return chain; },
        select: () => chain,
        eq: (...args: unknown[]) => { mocks.filters.push(args); return chain; },
        single: async () => ({ data: { id: 'habit-1' }, error: null }),
        maybeSingle: async () => (mocks.readFails ? { data: null, error: { message: 'read failed' } } : { data: { schedule_type: mocks.stored }, error: null }),
      };
      return chain;
    },
  }),
}));

const config: Record<ScheduleType, ScheduleConfig> = { daily: {}, times_per_week: { times: 3 }, specific_days: { days: [1, 3] }, every_x_days: { interval: 2, start_date: '2026-11-01' } };
const params = (schedule_type: ScheduleType, carry_over?: boolean) => ({ name: 'Gym', type: 'yes_no' as const, schedule_type, schedule_config: config[schedule_type], carry_over });

beforeEach(() => { vi.clearAllMocks(); mocks.stored = 'specific_days'; mocks.readFails = false; mocks.filters = []; });

describe('habit carry_over', () => {
  it.each(['specific_days', 'every_x_days'] as const)('create saves carry_over for %s', async (schedule) => {
    expect((await createHabit(params(schedule, true))).error).toBeNull();
    expect(mocks.insert.mock.calls[0][0]).toMatchObject({ carry_over: true });
    await createHabit(params(schedule));
    expect(mocks.insert.mock.calls[1][0]).toMatchObject({ carry_over: false });
  });
  it.each(['daily', 'times_per_week'] as const)('create forces carry_over false for %s', async (schedule) => {
    await createHabit(params(schedule, true));
    expect(mocks.insert.mock.calls[0][0]).toMatchObject({ carry_over: false });
  });
  it.each(['specific_days', 'every_x_days'] as const)('update saves carry_over for %s', async (schedule) => {
    expect((await updateHabit('habit-1', params(schedule, true))).error).toBeNull();
    expect(mocks.update.mock.calls[0][0]).toMatchObject({ carry_over: true });
    await updateHabit('habit-1', params(schedule, false));
    expect(mocks.update.mock.calls[1][0]).toMatchObject({ carry_over: false });
  });
  it.each(['daily', 'times_per_week'] as const)('update forces carry_over false for %s', async (schedule) => {
    await updateHabit('habit-1', params(schedule, true));
    expect(mocks.update.mock.calls[0][0]).toMatchObject({ carry_over: false });
    await updateHabit('habit-1', params(schedule));
    expect(mocks.update.mock.calls[1][0]).toMatchObject({ carry_over: false });
  });
  it('update changing specific_days to daily with carry_over omitted forces it false', async () => {
    await updateHabit('habit-1', { name: 'Gym', type: 'yes_no', schedule_type: 'daily', schedule_config: {} });
    expect(mocks.update.mock.calls[0][0]).toMatchObject({ carry_over: false, schedule_type: 'daily' });
  });
  it('update without a schedule checks the stored schedule before enabling carry_over', async () => {
    await updateHabit('habit-1', { carry_over: true });
    expect(mocks.update.mock.calls[0][0]).toMatchObject({ carry_over: true });
    expect(mocks.filters).toContainEqual(['user_id', 'user-1']);
    mocks.stored = 'daily';
    await updateHabit('habit-1', { carry_over: true });
    expect(mocks.update.mock.calls[1][0]).toMatchObject({ carry_over: false });
    await updateHabit('habit-1', { name: 'Renamed' });
    expect(mocks.update.mock.calls[2][0].carry_over).toBeUndefined();
  });
  it('update leaves carry_over untouched when the stored schedule read fails', async () => {
    mocks.readFails = true;
    expect((await updateHabit('habit-1', { name: 'Gym', carry_over: true })).error).toBeNull();
    expect(mocks.update.mock.calls[0][0]).toMatchObject({ name: 'Gym' });
    expect(mocks.update.mock.calls[0][0].carry_over).toBeUndefined();
  });
});

import { beforeEach, expect, it, vi } from 'vitest';
import { listTaskHistory, restoreTaskHistory, purgeTaskHistory } from '@/actions/task-history';

const mocks = vi.hoisted(() => ({ user: 'owner' as string | null, rpc: vi.fn(), from: vi.fn() }));
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => ({ auth: { getClaims: async () => ({ data: { claims: { sub: mocks.user } } }) }, rpc: mocks.rpc, from: mocks.from }) }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
beforeEach(() => { vi.clearAllMocks(); mocks.user = 'owner'; mocks.rpc.mockResolvedValue({ error: null }); });
it('purges before listing and scopes the history query to the owner', async () => {
  const chain: any = { select: vi.fn(() => chain), eq: vi.fn(() => chain), gte: vi.fn(() => chain), order: vi.fn(async () => ({ data: [{ action: 'deleted', created_at: '2026-09-30' }], error: null })) };
  mocks.from.mockReturnValue(chain);
  expect((await listTaskHistory({ filter: 'deleted' })).data).toHaveLength(1);
  expect(mocks.rpc).toHaveBeenCalledWith('purge_task_history');
  expect(chain.eq).toHaveBeenCalledWith('user_id', 'owner');
});
it('restores through the RPC and rejects anonymous calls', async () => {
  await restoreTaskHistory('entry');
  expect(mocks.rpc).toHaveBeenCalledWith('restore_task_history', { p_id: 'entry' });
  mocks.user = null;
  expect((await purgeTaskHistory()).error?.message).toBe('Unauthorized');
});

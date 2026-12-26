import { beforeEach, expect, it, vi } from 'vitest';
import { listTaskHistory, restoreTaskHistory, purgeTaskHistory } from '@/actions/task-history';

const mocks = vi.hoisted(() => ({ user: 'owner' as string | null, rpc: vi.fn(), from: vi.fn() }));
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => ({ auth: { getClaims: async () => ({ data: { claims: { sub: mocks.user } } }) }, rpc: mocks.rpc, from: mocks.from }) }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
beforeEach(() => { vi.clearAllMocks(); mocks.user = 'owner'; mocks.rpc.mockResolvedValue({ error: null }); });
it('purges before listing and scopes the history query to the owner', async () => {
  const chain: any = { select: vi.fn(() => chain), eq: vi.fn(() => chain), gte: vi.fn(() => chain), order: vi.fn(() => chain), range: vi.fn(async () => ({ data: [{ action: 'deleted', created_at: '2026-09-30' }], error: null })) };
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

/** A table fake that filters nothing and returns at most 1000 rows per request, like the hosted API. */
function mockRows(tables: Record<string, unknown[]>) {
  mocks.from.mockImplementation((table: string) => {
    let window = [0, 999];
    const chain: any = new Proxy({}, {
      get(_target, prop) {
        if (prop === 'then') return (resolve: (v: unknown) => unknown) => resolve({ data: (tables[table] ?? []).slice(window[0], window[1] + 1), error: null });
        return (...args: number[]) => { if (prop === 'range') window = args; return chain; };
      },
    });
    return chain;
  });
}
const done = '2026-11-15T09:00:00+00:00';

it('reads every page of history, states and day tasks', async () => {
  vi.useFakeTimers({ now: new Date('2026-11-16T12:00:00Z') });
  const filler = Array.from({ length: 1000 }, (_, i) => ({ id: `f${i}` }));
  mockRows({
    task_history: [...filler.map((row) => ({ ...row, action: 'moved', created_at: done })), { id: 'last', action: 'moved', created_at: done }],
    day_task_states: [...filler.map((row) => ({ task_id: row.id, state_date: '2026-11-15', completed_at: null })), { task_id: 'late', state_date: '2026-11-15', completed_at: done }],
    day_tasks: [...filler.map((row) => ({ ...row, name: 'Open' })), { id: 'late', name: 'Late page', type: 'yes_no' }],
  });
  const result = await listTaskHistory();
  expect(result.data).toHaveLength(1002);
  expect(result.data?.some((row) => row.name === 'Late page')).toBe(true);
  vi.useRealTimers();
});

it('shows tasks completed in the list once, without repeating linked ones', async () => {
  vi.useFakeTimers({ now: new Date('2026-11-16T12:00:00Z') });
  mockRows({
    day_task_states: [{ task_id: 'day', state_date: '2026-11-15', completed_at: done }],
    day_tasks: [{ id: 'day', name: 'Linked', type: 'yes_no', source_task_id: 'linked' }],
    tasks: [{ id: 'plain', name: 'Plain', completed_at: done }, { id: 'linked', name: 'Linked', completed_at: done }],
  });
  const result = await listTaskHistory({ filter: 'completed' });
  expect(result.data?.map((row) => [row.id, row.source])).toEqual(expect.arrayContaining([['plain', 'backlog'], ['day', 'day_task']]));
  expect(result.data).toHaveLength(2);
  vi.useRealTimers();
});

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createBreak, deleteBreak, endBreakToday, listBreaks, updateBreak } from '@/actions/breaks';
import { revalidatePath } from 'next/cache';

type Op = { table: string; op: string; payload?: unknown; filters: [string, unknown][] };
const ops: Op[] = [];
let claims: { sub: string } | null = { sub: 'user-1' };
let existing: Record<string, unknown>[] = [];
let timezone = 'UTC';

function builder(table: string) {
  const state: Op = { table, op: 'select', filters: [] };
  const result = () => {
    ops.push(state);
    if (table === 'profiles') return { data: { timezone }, error: null };
    if (state.op === 'select') return { data: existing, error: null };
    return { data: { id: 'b1', ...(state.payload as object) }, error: null };
  };
  const b: any = {
    select: () => b,
    eq: (k: string, v: unknown) => { state.filters.push([k, v]); return b; },
    neq: (k: string, v: unknown) => { state.filters.push([`neq:${k}`, v]); return b; },
    lte: (k: string, v: unknown) => { state.filters.push([`lte:${k}`, v]); return b; },
    gte: (k: string, v: unknown) => { state.filters.push([`gte:${k}`, v]); return b; },
    order: () => b,
    insert: (p: unknown) => { state.op = 'insert'; state.payload = p; return b; },
    update: (p: unknown) => { state.op = 'update'; state.payload = p; return b; },
    delete: () => { state.op = 'delete'; return b; },
    maybeSingle: async () => {
      ops.push(state);
      if (table === 'profiles') return { data: { timezone }, error: null };
      return { data: existing[0] ?? null, error: null };
    },
    single: async () => result(),
    then: (resolve: (v: unknown) => void) => resolve(result()),
  };
  return b;
}
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => ({ auth: { getClaims: async () => ({ data: claims ? { claims } : null, error: null }) }, from: builder }) }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));

beforeEach(() => { ops.length = 0; claims = { sub: 'user-1' }; existing = []; timezone = 'UTC'; vi.mocked(revalidatePath).mockClear(); });
const writes = () => ops.filter((o) => o.op !== 'select');

describe('breaks actions', () => {
  it('rejects every call when unauthenticated', async () => {
    claims = null;
    expect((await listBreaks()).error?.message).toBe('Unauthorized');
    expect((await createBreak({ startDate: '2026-11-10', endDate: '2026-11-11' })).error?.message).toBe('Unauthorized');
    expect((await updateBreak('b1', { startDate: '2026-11-10', endDate: '2026-11-11' })).error?.message).toBe('Unauthorized');
    expect((await deleteBreak('b1')).error?.message).toBe('Unauthorized');
    expect((await endBreakToday('b1')).error?.message).toBe('Unauthorized');
    expect(ops).toHaveLength(0);
  });

  it('lists only the owner rows', async () => {
    existing = [{ id: 'b1', start_date: '2026-11-10', end_date: '2026-11-11' }];
    const result = await listBreaks();
    expect(result.data).toHaveLength(1);
    expect(ops[0].filters).toContainEqual(['user_id', 'user-1']);
  });

  it('rejects invalid dates before touching the table', async () => {
    expect((await createBreak({ startDate: '2026-02-31', endDate: '2026-03-02' })).error?.message).toMatch(/valid/i);
    expect((await createBreak({ startDate: '2026-11-10', endDate: '2026-11-09' })).error?.message).toMatch(/on or after/i);
    expect(ops).toHaveLength(0);
  });

  it('checks overlap against only the overlapping rows (M3)', async () => {
    await createBreak({ startDate: '2026-11-10', endDate: '2026-11-12' });
    const read = ops.find((o) => o.table === 'user_breaks' && o.op === 'select')!;
    expect(read.filters).toEqual(expect.arrayContaining([['user_id', 'user-1'], ['lte:start_date', '2026-11-12'], ['gte:end_date', '2026-11-10']]));
    ops.length = 0;
    await updateBreak('b1', { startDate: '2026-11-10', endDate: '2026-11-15' });
    const updateRead = ops.find((o) => o.table === 'user_breaks' && o.op === 'select')!;
    expect(updateRead.filters).toEqual(expect.arrayContaining([['neq:id', 'b1'], ['lte:start_date', '2026-11-15'], ['gte:end_date', '2026-11-10']]));
  });

  it('rejects an overlapping break with a clear message', async () => {
    existing = [{ id: 'b0', start_date: '2026-11-10', end_date: '2026-11-14' }];
    const result = await createBreak({ startDate: '2026-11-13', endDate: '2026-11-16' });
    expect(result.error?.message).toMatch(/overlaps/i);
    expect(writes()).toHaveLength(0);
  });

  it('creates an owner-scoped break and revalidates the pages that show it', async () => {
    const result = await createBreak({ startDate: '2026-11-10', endDate: '2026-11-12', label: ' Trip ' });
    expect(result.error).toBeNull();
    expect(writes()[0]).toMatchObject({ table: 'user_breaks', op: 'insert', payload: { user_id: 'user-1', start_date: '2026-11-10', end_date: '2026-11-12', label: 'Trip' } });
    const paths = vi.mocked(revalidatePath).mock.calls.map((c) => c[0]);
    expect(paths).toEqual(expect.arrayContaining(['/', '/settings/breaks', '/stats', '/day/[date]']));
  });

  it('update ignores itself when checking overlap and scopes by owner', async () => {
    existing = [{ id: 'b1', start_date: '2026-11-10', end_date: '2026-11-14' }];
    const result = await updateBreak('b1', { startDate: '2026-11-10', endDate: '2026-11-15' });
    expect(result.error).toBeNull();
    const update = writes()[0];
    expect(update.filters).toEqual(expect.arrayContaining([['id', 'b1'], ['user_id', 'user-1']]));
  });

  it('deletes with owner scope', async () => {
    expect((await deleteBreak('b1')).error).toBeNull();
    expect(writes()[0]).toMatchObject({ op: 'delete' });
    expect(writes()[0].filters).toEqual(expect.arrayContaining([['id', 'b1'], ['user_id', 'user-1']]));
  });

  describe('endBreakToday', () => {
    // 12 Nov 12:00 UTC: 12 Nov in UTC, 13 Nov in Kiritimati (UTC+14).
    beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-11-12T12:00:00.000Z')); });
    afterEach(() => { vi.useRealTimers(); });

    it('ends yesterday when the break started earlier', async () => {
      existing = [{ id: 'b1', start_date: '2026-11-10', end_date: '2026-11-20' }];
      expect((await endBreakToday('b1')).error).toBeNull();
      expect(writes()[0]).toMatchObject({ op: 'update', payload: { end_date: '2026-11-11' } });
    });
    it('deletes the break when it starts today', async () => {
      existing = [{ id: 'b1', start_date: '2026-11-12', end_date: '2026-11-20' }];
      expect((await endBreakToday('b1')).error).toBeNull();
      expect(writes()[0]).toMatchObject({ op: 'delete' });
    });
    it('derives today from the profile time zone', async () => {
      timezone = 'Pacific/Kiritimati';
      existing = [{ id: 'b1', start_date: '2026-11-10', end_date: '2026-11-20' }];
      expect((await endBreakToday('b1')).error).toBeNull();
      expect(writes()[0]).toMatchObject({ op: 'update', payload: { end_date: '2026-11-12' } });
    });
    it('ignores a day supplied by the client (M2)', async () => {
      existing = [{ id: 'b1', start_date: '2026-11-01', end_date: '2026-11-20' }];
      const call = endBreakToday as unknown as (id: string, todayKey?: string) => ReturnType<typeof endBreakToday>;
      expect((await call('b1', '2026-11-05')).error).toBeNull();
      expect(writes()[0]).toMatchObject({ op: 'update', payload: { end_date: '2026-11-11' } });
    });
    it('rejects a break that is not active today', async () => {
      existing = [{ id: 'b1', start_date: '2026-11-01', end_date: '2026-11-05' }];
      expect((await endBreakToday('b1')).error?.message).toMatch(/not.*active/i);
      expect(writes()).toHaveLength(0);
    });
  });
});

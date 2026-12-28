import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createBreak, deleteBreak, endBreakToday, listBreaks, markBreakDay, unmarkBreakDay, restoreBreakDay, updateBreak } from '@/actions/breaks';
import { revalidatePath } from 'next/cache';

type Op = { table: string; op: string; payload?: unknown; filters: [string, unknown][] };
const ops: Op[] = [];
let claims: { sub: string } | null = { sub: 'user-1' };
let existing: Record<string, unknown>[] = [];
let timezone = 'UTC';
/** Rows returned by every select after the first (simulates a concurrent change); null = same as `existing`. */
let laterRows: Record<string, unknown>[] | null = null;
/** Fail the first write of this kind. */
let failWrite: string | null = null;
let selectCount = 0;
let zeroWrite: string | null = null;

/** Applies the range filters a select used, like PostgREST would. */
function filterRows(rows: Record<string, unknown>[], filters: [string, unknown][]) {
  return rows.filter((row) => filters.every(([k, v]) => {
    if (k === 'lte:start_date') return (row.start_date as string) <= (v as string);
    if (k === 'gte:end_date') return (row.end_date as string) >= (v as string);
    if (k === 'neq:id') return row.id !== v;
    return true;
  }));
}

function builder(table: string) {
  const state: Op = { table, op: 'select', filters: [] };
  const result = () => {
    ops.push(state);
    if (table === 'profiles') return { data: { timezone }, error: null };
    if (state.op === 'select') {
      selectCount += 1;
      return { data: filterRows(selectCount > 1 && laterRows ? laterRows : existing, state.filters), error: null };
    }
    if (zeroWrite === state.op) return { data: null, error: null };
    if (failWrite === state.op) { failWrite = null; return { data: null, error: { message: `${state.op} failed` } }; }
    return { data: { id: 'b1', ...(state.payload as object) }, error: null };
  };
  const b: any = {
    select: () => b,
    eq: (k: string, v: unknown) => { state.filters.push([k, v]); return b; },
    is: (k: string, v: unknown) => { state.filters.push([`is:${k}`, v]); return b; },
    neq: (k: string, v: unknown) => { state.filters.push([`neq:${k}`, v]); return b; },
    lte: (k: string, v: unknown) => { state.filters.push([`lte:${k}`, v]); return b; },
    gte: (k: string, v: unknown) => { state.filters.push([`gte:${k}`, v]); return b; },
    order: (k: string) => { state.filters.push([`order:${k}`, true]); return b; },
    insert: (p: unknown) => { state.op = 'insert'; state.payload = p; return b; },
    update: (p: unknown) => { state.op = 'update'; state.payload = p; return b; },
    delete: () => { state.op = 'delete'; return b; },
    maybeSingle: async () => {
      if (state.op !== 'select') return result();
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

beforeEach(() => { ops.length = 0; claims = { sub: 'user-1' }; existing = []; timezone = 'UTC'; laterRows = null; failWrite = null; selectCount = 0; zeroWrite = null; vi.mocked(revalidatePath).mockClear(); });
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

  it('reads the day neighbourhood ordered by start_date then id', async () => {
    await markBreakDay('2026-11-15');
    const read = ops.find((o) => o.table === 'user_breaks' && o.op === 'select')!;
    const order = read.filters.filter(([k]) => k.startsWith('order:')).map(([k]) => k);
    expect(order).toEqual(['order:start_date', 'order:id']);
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
    expect(paths).toEqual(expect.arrayContaining(['/', '/habits', '/settings/breaks', '/stats', '/day/[date]']));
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

  describe('markBreakDay / unmarkBreakDay', () => {
    const reads = () => ops.filter((o) => o.op === 'select');
    const paths = () => vi.mocked(revalidatePath).mock.calls.map((c) => c[0]);

    it('rejects unauthenticated calls', async () => {
      claims = null;
      expect((await markBreakDay('2026-11-17')).error?.message).toBe('Unauthorized');
      expect((await unmarkBreakDay('2026-11-17')).error?.message).toBe('Unauthorized');
      expect(ops).toHaveLength(0);
    });

    it('rejects an invalid date key before touching the table', async () => {
      expect((await markBreakDay('2026-02-31')).error?.message).toMatch(/valid date/i);
      expect((await unmarkBreakDay('soon')).error?.message).toMatch(/valid date/i);
      expect((await markBreakDay(42 as unknown as string)).error?.message).toMatch(/valid date/i);
      expect(ops).toHaveLength(0);
    });

    it('reads only the owner breaks touching day-1..day+1', async () => {
      await markBreakDay('2026-11-17');
      expect(reads()[0].filters).toEqual(expect.arrayContaining([['user_id', 'user-1'], ['lte:start_date', '2026-11-18'], ['gte:end_date', '2026-11-16']]));
    });

    it('marks an isolated day with an owner-scoped 1-day insert and revalidates', async () => {
      const result = await markBreakDay('2026-11-17');
      expect(result).toMatchObject({ data: { changed: true, summary: 'Break now Nov 17' }, error: null });
      expect(writes()).toHaveLength(1);
      expect(writes()[0]).toMatchObject({ op: 'insert', payload: { user_id: 'user-1', start_date: '2026-11-17', end_date: '2026-11-17', label: null } });
      expect(paths()).toEqual(expect.arrayContaining(['/', '/habits', '/settings/breaks', '/stats', '/planner', '/day/[date]', '/day/2026-11-17']));
    });

    it('extends the previous break with an owner-scoped update', async () => {
      existing = [{ id: 'a', start_date: '2026-11-14', end_date: '2026-11-16', label: 'Trip' }];
      const result = await markBreakDay('2026-11-17');
      expect(result.data?.summary).toBe('Break now Nov 14 – Nov 17');
      expect(writes()).toEqual([expect.objectContaining({ op: 'update', payload: { start_date: '2026-11-14', end_date: '2026-11-17', label: 'Trip' } })]);
      expect(writes()[0].filters).toEqual(expect.arrayContaining([['id', 'a'], ['user_id', 'user-1']]));
    });

    it('merges: updates A first (overlap check skips B), then deletes B, both owner-scoped', async () => {
      existing = [
        { id: 'a', start_date: '2026-11-14', end_date: '2026-11-16', label: null },
        { id: 'b', start_date: '2026-11-18', end_date: '2026-11-20', label: 'Beach' },
      ];
      const result = await markBreakDay('2026-11-17');
      expect(result.error).toBeNull();
      expect(result.data?.summary).toBe('Break now Nov 14 – Nov 20');
      expect(writes().map((o) => o.op)).toEqual(['update', 'delete']);
      expect(writes()[0]).toMatchObject({ payload: { start_date: '2026-11-14', end_date: '2026-11-20', label: 'Beach' } });
      expect(writes()[0].filters).toEqual(expect.arrayContaining([['id', 'a'], ['user_id', 'user-1']]));
      expect(writes()[1].filters).toEqual(expect.arrayContaining([['id', 'b'], ['user_id', 'user-1']]));
      const recheck = reads()[1];
      expect(recheck.filters).toEqual(expect.arrayContaining([['user_id', 'user-1'], ['neq:id', 'a'], ['lte:start_date', '2026-11-20'], ['gte:end_date', '2026-11-14']]));
    });

    it('still rejects a merge that overlaps a third break created meanwhile', async () => {
      existing = [
        { id: 'a', start_date: '2026-11-14', end_date: '2026-11-16', label: null },
        { id: 'b', start_date: '2026-11-18', end_date: '2026-11-20', label: null },
      ];
      laterRows = [...existing, { id: 'c', start_date: '2026-11-19', end_date: '2026-11-19', label: null }];
      const result = await markBreakDay('2026-11-17');
      expect(result.error?.message).toMatch(/overlaps/i);
      expect(writes()).toHaveLength(0);
      expect(revalidatePath).not.toHaveBeenCalled();
    });

    it('reports a partial merge failure and still revalidates', async () => {
      existing = [
        { id: 'a', start_date: '2026-11-14', end_date: '2026-11-16', label: null },
        { id: 'b', start_date: '2026-11-18', end_date: '2026-11-20', label: null },
      ];
      failWrite = 'delete';
      const result = await markBreakDay('2026-11-17');
      expect(result.data).toBeNull();
      expect(result.error?.message).toMatch(/delete failed/);
      expect(result.error?.message).toMatch(/part/i);
      expect(paths()).toContain('/day/2026-11-17');
    });

    it('marking a day already on break is a no-op success', async () => {
      existing = [{ id: 'a', start_date: '2026-11-14', end_date: '2026-11-20', label: null }];
      const result = await markBreakDay('2026-11-17');
      expect(result).toMatchObject({ data: { changed: false, summary: 'Nov 17 is already a break day' }, error: null });
      expect(writes()).toHaveLength(0);
    });

    it('unmarks a middle day: inserts the labelled tail, then shortens X, both owner-scoped', async () => {
      existing = [{ id: 'x', start_date: '2026-11-14', end_date: '2026-11-20', label: 'Trip' }];
      const result = await unmarkBreakDay('2026-11-16');
      expect(result.data?.summary).toBe('Break now Nov 14 – Nov 15 and Nov 17 – Nov 20');
      expect(writes().map((o) => o.op)).toEqual(['insert', 'update']);
      expect(writes()[1]).toMatchObject({ payload: { start_date: '2026-11-14', end_date: '2026-11-15', label: 'Trip' } });
      expect(writes()[1].filters).toEqual(expect.arrayContaining([['id', 'x'], ['user_id', 'user-1']]));
      expect(writes()[0]).toMatchObject({ payload: { user_id: 'user-1', start_date: '2026-11-17', end_date: '2026-11-20', label: 'Trip' } });
      expect(paths()).toContain('/day/2026-11-16');
    });

    it('leaves the break untouched when the tail of a split cannot be saved', async () => {
      existing = [{ id: 'x', start_date: '2026-11-14', end_date: '2026-11-20', label: 'Trip' }];
      failWrite = 'insert';
      const result = await unmarkBreakDay('2026-11-16');
      expect(result.error?.message).toBe('insert failed');
      expect(writes().map((o) => o.op)).toEqual(['insert']);
    });

    it('removes the new tail again when shortening the break fails', async () => {
      existing = [{ id: 'x', start_date: '2026-11-14', end_date: '2026-11-20', label: 'Trip' }];
      failWrite = 'update';
      const result = await unmarkBreakDay('2026-11-16');
      expect(result.error?.message).toBe('update failed');
      expect(writes().map((o) => o.op)).toEqual(['insert', 'update', 'delete']);
      expect(writes()[2].filters).toEqual(expect.arrayContaining([['id', 'b1'], ['user_id', 'user-1']]));
    });

    it('keeps the new tail when the failed shortening was saved after all', async () => {
      existing = [{ id: 'x', start_date: '2026-11-14', end_date: '2026-11-20', label: 'Trip' }];
      laterRows = [{ id: 'x', start_date: '2026-11-14', end_date: '2026-11-15', label: 'Trip' }];
      failWrite = 'update';
      const result = await unmarkBreakDay('2026-11-16');
      expect(result.error?.message).toMatch(/part/i);
      expect(writes().map((o) => o.op)).toEqual(['insert', 'update']);
    });

    it('unmarks a 1-day break with an owner-scoped delete', async () => {
      existing = [{ id: 'x', start_date: '2026-11-17', end_date: '2026-11-17', label: null }];
      const result = await unmarkBreakDay('2026-11-17');
      expect(result.data?.summary).toBe('Nov 17 is no longer a break day');
      expect(writes()).toEqual([expect.objectContaining({ op: 'delete' })]);
      expect(writes()[0].filters).toEqual(expect.arrayContaining([['id', 'x'], ['user_id', 'user-1']]));
    });

    it('unmarking a day not on break is a no-op success', async () => {
      const result = await unmarkBreakDay('2026-11-17');
      expect(result).toMatchObject({ data: { changed: false, summary: 'Nov 17 is not a break day' }, error: null });
      expect(writes()).toHaveLength(0);
      expect(revalidatePath).not.toHaveBeenCalled();
    });
  });
});

it('rejects malformed Undo snapshots before writes', async () => {
  expect((await restoreBreakDay({})).error?.message).toMatch(/snapshot/i);
  expect(writes()).toHaveLength(0);
});

it('stops before deleting the neighbour if the merge target vanished', async () => {
  existing = [
    { id: 'a', start_date: '2026-11-14', end_date: '2026-11-16', label: null },
    { id: 'b', start_date: '2026-11-18', end_date: '2026-11-20', label: 'Beach' },
  ];
  zeroWrite = 'update';
  expect((await markBreakDay('2026-11-17')).error?.message).toMatch(/breaks have changed/i);
  expect(writes().map((o) => o.op)).toEqual(['update']);
  expect(writes()[0].filters).toEqual(expect.arrayContaining([['start_date', '2026-11-14'], ['end_date', '2026-11-16'], ['is:label', null]]));
});
it('matches the original label and range when deleting a day', async () => {
  existing = [{ id: 'a', start_date: '2026-11-17', end_date: '2026-11-17', label: 'Rest' }];
  zeroWrite = 'delete';
  expect((await unmarkBreakDay('2026-11-17')).error?.message).toMatch(/breaks have changed/i);
  expect(writes()[0].filters).toEqual(expect.arrayContaining([['start_date', '2026-11-17'], ['end_date', '2026-11-17'], ['label', 'Rest']]));
});
it.each(['update', 'delete'])('rejects a zero-row settings %s', async (op) => {
  zeroWrite = op;
  const result = op === 'update' ? await updateBreak('gone', { startDate: '2026-11-17', endDate: '2026-11-17' }) : await deleteBreak('gone');
  expect(result.error?.message).toMatch(/breaks have changed/i);
});
it('rejects a zero-row end-today delete', async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-11-17T12:00:00Z'));
  try {
    existing = [{ id: 'a', start_date: '2026-11-17', end_date: '2026-11-17', label: null }];
    zeroWrite = 'delete';
    expect((await endBreakToday('a')).error?.message).toMatch(/breaks have changed/i);
  } finally { vi.useRealTimers(); }
});

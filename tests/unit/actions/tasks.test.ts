import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createTask, createTasks, importTasks, reorderTasks, updateTask } from '@/actions/tasks';

const from = vi.fn();
const rpc = vi.fn();
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => ({ auth: { getClaims: async () => ({ data: { claims: { sub: 'user-1' } }, error: null }) }, from, rpc }) }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));

describe('task action validation', () => {
  beforeEach(() => from.mockClear());

  it('rejects blank and oversized names before querying the table', async () => {
    expect((await createTask({ name: '   ' })).error?.message).toMatch(/between 1 and 200/);
    expect((await createTask({ name: 'x'.repeat(201) })).error?.message).toMatch(/between 1 and 200/);
    expect(from).not.toHaveBeenCalled();
  });

  it('rejects a note over 2000 chars and ignores effort', async () => {
    expect((await createTask({ name: 'Task', note: 'n'.repeat(2001) })).error?.message).toMatch(/2000/);
    expect(from).not.toHaveBeenCalled();
  });

  it('rejects tag >32 chars', async () => {
    expect((await createTask({ name: 'Task', tags: ['x'.repeat(33)] })).error?.message).toMatch(/32/);
    expect(from).not.toHaveBeenCalled();
  });

  it('rejects bad priority', async () => {
    expect((await createTask({ name: 'Task', priority: 'urgent' as never })).error?.message).toMatch(/priority/i);
    expect(from).not.toHaveBeenCalled();
  });

  it('rejects bad due date', async () => {
    expect((await createTask({ name: 'Task', due_date: '2026-02-31' })).error?.message).toMatch(/due date/i);
    expect((await createTask({ name: 'Task', due_date: 'tomorrow' })).error?.message).toMatch(/due date/i);
    expect(from).not.toHaveBeenCalled();
  });

  const mockCreate = (minRank: number | null) => {
    const insert = vi.fn<(arg: unknown) => unknown>(() => ({ select: () => ({ single: async () => ({ data: { id: 'x' }, error: null }) }) }));
    from.mockImplementation(() => ({
      select: () => ({ eq: () => ({ order: () => ({ limit: () => ({ maybeSingle: async () => ({ data: minRank === null ? null : { rank: minRank }, error: null }) }) }) }) }),
      insert,
    }));
    return insert;
  };

  it('createTask trims, defaults priority to normal and ranks above the current minimum', async () => {
    const insert = mockCreate(3);
    await createTask({ name: '  x  ', effort: 4 } as never);
    expect(insert).toHaveBeenCalledWith(expect.objectContaining({ user_id: 'user-1', name: 'x', priority: 'normal', tags: [], due_date: null, note: null, rank: 2 }));
    expect(insert.mock.calls[0][0]).not.toHaveProperty('effort');
  });

  it('createTask uses rank 0 for an empty list and trims the note', async () => {
    const insert = mockCreate(null);
    await createTask({ name: 'x', note: '  hello ' });
    expect(insert).toHaveBeenCalledWith(expect.objectContaining({ rank: 0, note: 'hello' }));
  });
});

describe('createTasks', () => {
  beforeEach(() => from.mockReset());

  it('rejects 501 names, blank names and long names before querying', async () => {
    expect((await createTasks(Array.from({ length: 501 }, (_, i) => `t${i}`))).error?.message).toMatch(/500/);
    expect((await createTasks(['ok', '  '])).error?.message).toMatch(/between 1 and 200/);
    expect((await createTasks(['x'.repeat(201)])).error?.message).toMatch(/between 1 and 200/);
    expect(from).not.toHaveBeenCalled();
  });

  it('inserts in one batch preserving order top-down, above the current minimum', async () => {
    const insert = vi.fn<(arg: unknown) => unknown>(() => ({ select: async () => ({ data: [], error: null }) }));
    from.mockImplementation(() => ({
      select: () => ({ eq: () => ({ order: () => ({ limit: () => ({ maybeSingle: async () => ({ data: { rank: 5 }, error: null }) }) }) }) }),
      insert,
    }));
    await createTasks([' a ', 'b', 'c']);
    expect(insert).toHaveBeenCalledTimes(1);
    const rows = insert.mock.calls[0][0] as Array<{ name: string; rank: number }>;
    expect(rows.map((r) => [r.name, r.rank])).toEqual([['a', 2], ['b', 3], ['c', 4]]);
  });
});

describe('reorderTasks', () => {
  beforeEach(() => { from.mockReset(); rpc.mockReset(); });

  it('passes ids to the RPC', async () => {
    rpc.mockResolvedValue({ error: null });
    expect((await reorderTasks(['a', 'b'])).error).toBeNull();
    expect(rpc).toHaveBeenCalledWith('reorder_list_tasks', { p_ordered_ids: ['a', 'b'] });
    expect(from).not.toHaveBeenCalled();
  });

  it('surfaces the RPC error', async () => {
    rpc.mockResolvedValue({ error: new Error('Task order is out of date') });
    expect((await reorderTasks(['a'])).error?.message).toBe('Task order is out of date');
  });
});

describe('updateTask writes only the fields it was given', () => {
  beforeEach(() => from.mockReset());
  const capture = () => {
    const update = vi.fn<(values: Record<string, unknown>) => unknown>(() => {
      const chain = { eq: () => chain, select: () => ({ single: async () => ({ data: { id: 't' }, error: null }) }) };
      return chain;
    });
    from.mockImplementation(() => ({ update }));
    return () => update.mock.calls[0][0];
  };

  it('update without tags leaves tags untouched', async () => {
    const written = capture();
    await updateTask('t', { name: 'Task', priority: 'high' });
    expect(written()).not.toHaveProperty('tags');
    expect(written()).toMatchObject({ name: 'Task', priority: 'high' });
  });

  it('update without due_date leaves due_date untouched', async () => {
    const written = capture();
    await updateTask('t', { name: 'Task', tags: ['a'] });
    expect(written()).not.toHaveProperty('due_date');
    expect(written()).toMatchObject({ tags: ['a'] });
  });

  it('update without priority leaves priority untouched', async () => {
    const written = capture();
    await updateTask('t', { name: 'Task', due_date: '2026-10-01' });
    expect(written()).not.toHaveProperty('priority');
    expect(written()).toEqual({ name: 'Task', due_date: '2026-10-01' });
  });

  it('cannot set completed_at, rank, user_id or effort', async () => {
    const written = capture();
    await updateTask('t', { name: 'Task', completed_at: 'now', rank: -9, user_id: 'other', effort: 3 } as never);
    expect(written()).toEqual({ name: 'Task' });
  });

  it('updates the note (trimmed, empty clears) and validates length', async () => {
    const written = capture();
    await updateTask('t', { note: '  hi ' });
    expect(written()).toEqual({ note: 'hi' });
    await updateTask('t', { note: '   ' });
    expect(from.mock.results.at(-1)).toBeDefined();
    expect((await updateTask('t', { note: 'n'.repeat(2001) })).error?.message).toMatch(/2000/);
    expect((await updateTask('t', { name: '  ' })).error?.message).toMatch(/between 1 and 200/);
  });

  it('explicit null/empty values still clear fields, and present fields are validated', async () => {
    const written = capture();
    await updateTask('t', { name: 'Task', due_date: null, tags: [] });
    expect(written()).toEqual({ name: 'Task', due_date: null, tags: [] });
    expect((await updateTask('t', { name: 'Task', priority: 'urgent' as never })).error?.message).toMatch(/priority/i);
  });
});

describe('importTasks', () => {
  beforeEach(() => from.mockClear());

  it('rejects a payload over 500 items before touching the database', async () => {
    const items = Array.from({ length: 501 }, (_, index) => ({ name: `Task ${index}`, effort: null }));
    const result = await importTasks(items);
    expect(result.error?.message).toMatch(/500/);
    expect(from).not.toHaveBeenCalled();
  });

  it('dedupes against existing and duplicate names and inserts the rest once', async () => {
    // Existing list already has "Buy milk" (case-insensitive) at rank 4.
    const select = vi.fn().mockResolvedValue({ data: [{ name: 'Buy milk', rank: 4 }], error: null });
    const insertSelect = vi.fn().mockResolvedValue({ data: [{ id: 'a', name: 'Call plumber', effort: null, rank: 5 }, { id: 'b', name: 'Water plants', effort: 2, rank: 6 }], error: null });
    const insert = vi.fn(() => ({ select: insertSelect }));
    from.mockImplementation(() => ({ select: vi.fn(() => ({ eq: () => ({ order: () => ({ range: select }) }) })), insert }));

    const result = await importTasks([
      { name: 'buy milk', effort: 1 }, // duplicate of existing (case-insensitive)
      { name: 'Call plumber', effort: null },
      { name: 'Water plants', effort: 2 },
      { name: 'Water plants', effort: 5 }, // duplicate within payload
      { name: '   ', effort: null }, // invalid (blank)
    ]);

    expect(result.error).toBeNull();
    expect(result.data).toMatchObject({ inserted: 2, skipped: 2, invalid: 1 });
    // One bulk insert, placed above the existing minimum in file order (min 4, 2 rows → 2, 3).
    expect(insert).toHaveBeenCalledTimes(1);
    const rows = (insert.mock.calls as unknown as Array<Array<Array<{ rank: number }>>>)[0][0];
    expect(rows).toHaveLength(2);
    expect(rows.map((row) => row.rank)).toEqual([2, 3]);
  });

  it('finds duplicates and the lowest rank past the first page of stored tasks', async () => {
    const stored = [...Array.from({ length: 1000 }, (_, index) => ({ name: `Task ${index}`, rank: index })), { name: 'Buy milk', rank: -3 }];
    const range = vi.fn(async (start: number, end: number) => ({ data: stored.slice(start, Math.min(end + 1, start + 1000)), error: null }));
    const insert = vi.fn<(rows: Array<{ name: string; rank: number }>) => unknown>(() => ({ select: async () => ({ data: [], error: null }) }));
    from.mockImplementation(() => ({ select: () => ({ eq: () => ({ order: () => ({ range }) }) }), insert }));
    const result = await importTasks([{ name: 'buy milk' }, { name: 'Call plumber' }]);
    expect(result.data).toMatchObject({ skipped: 1 });
    expect(insert.mock.calls[0][0]).toEqual([expect.objectContaining({ name: 'Call plumber', rank: -4 })]);
  });

  it('importTasks persists tags/priority/due_date', async () => {
    const select = vi.fn().mockResolvedValue({ data: [], error: null });
    const insertSelect = vi.fn().mockResolvedValue({ data: [], error: null });
    const insert = vi.fn(() => ({ select: insertSelect }));
    from.mockImplementation(() => ({ select: vi.fn(() => ({ eq: () => ({ order: () => ({ range: select }) }) })), insert }));

    const result = await importTasks([
      { name: 'A', effort: null, tags: 'Home; Work', priority: 'high', due_date: '2026-12-01' },
      { name: 'B', effort: 2, tags: ['x'.repeat(33)] }, // invalid tag
      { name: 'C', effort: null, priority: 'bogus' as never }, // invalid priority
      { name: 'D', effort: null, due_date: 'nope' }, // invalid date
      { name: 'E', effort: null }, // defaults
    ]);

    expect(result.data).toMatchObject({ invalid: 3 });
    const rows = (insert.mock.calls as unknown as Array<Array<Array<Record<string, unknown>>>>)[0][0];
    expect(rows[0]).toMatchObject({ name: 'A', tags: ['home', 'work'], priority: 'high', due_date: '2026-12-01' });
    expect(rows[1]).toMatchObject({ name: 'E', tags: [], priority: 'normal', due_date: null });
  });
});

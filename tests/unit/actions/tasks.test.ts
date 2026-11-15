import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createTask, importTasks, promoteTask, updateTask } from '@/actions/tasks';

const from = vi.fn();
const rpc = vi.fn();
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => ({ auth: { getClaims: async () => ({ data: { claims: { sub: 'user-1' } }, error: null }) }, from, rpc }) }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));

describe('task action validation', () => {
  beforeEach(() => from.mockClear());

  it('promotes atomically through the owner-checked RPC', async () => {
    rpc.mockResolvedValue({ data: { id: 'day' }, error: null });
    expect((await promoteTask('task', { taskDate: '2026-09-29', type: 'track', targetValue: 1.5 })).data).toEqual({ id: 'day' });
    expect(rpc).toHaveBeenCalledWith('promote_backlog_task', { p_task_id: 'task', p_task_date: '2026-09-29', p_type: 'track', p_target_value: 1.5, p_target_unit: 'times' });
    expect(from).not.toHaveBeenCalled();
  });

  it('rejects blank and oversized names before querying the table', async () => {
    expect((await createTask({ name: '   ' })).error?.message).toMatch(/between 1 and 200/);
    expect((await createTask({ name: 'x'.repeat(201) })).error?.message).toMatch(/between 1 and 200/);
    expect(from).not.toHaveBeenCalled();
  });

  it('rejects effort outside the integer 1–5 range', async () => {
    expect((await createTask({ name: 'Task', effort: 1.5 })).error?.message).toMatch(/whole number/);
    expect((await createTask({ name: 'Task', effort: 6 })).error?.message).toMatch(/whole number/);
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

  it('createTask defaults priority to normal', async () => {
    const insert = vi.fn(() => ({ select: () => ({ single: async () => ({ data: { id: 'x' }, error: null }) }) }));
    from.mockImplementation(() => ({
      select: () => ({ eq: () => ({ order: () => ({ limit: () => ({ maybeSingle: async () => ({ data: null, error: null }) }) }) }) }),
      insert,
    }));
    await createTask({ name: 'Task' });
    expect(insert).toHaveBeenCalledWith(expect.objectContaining({ priority: 'normal', tags: [], due_date: null }));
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
    expect(written()).not.toHaveProperty('effort');
    expect(written()).toEqual({ name: 'Task', due_date: '2026-10-01' });
  });

  it('explicit null/empty values still clear fields, and present fields are validated', async () => {
    const written = capture();
    await updateTask('t', { name: 'Task', effort: null, due_date: null, tags: [] });
    expect(written()).toEqual({ name: 'Task', effort: null, due_date: null, tags: [] });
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
    // Existing backlog already has "Buy milk" (case-insensitive) at rank 4.
    const select = vi.fn().mockResolvedValue({ data: [{ name: 'Buy milk', rank: 4 }], error: null });
    const insertSelect = vi.fn().mockResolvedValue({ data: [{ id: 'a', name: 'Call plumber', effort: null, rank: 5 }, { id: 'b', name: 'Water plants', effort: 2, rank: 6 }], error: null });
    const insert = vi.fn(() => ({ select: insertSelect }));
    from.mockImplementation(() => ({ select: vi.fn(() => ({ eq: select })), insert }));

    const result = await importTasks([
      { name: 'buy milk', effort: 1 }, // duplicate of existing (case-insensitive)
      { name: 'Call plumber', effort: null },
      { name: 'Water plants', effort: 2 },
      { name: 'Water plants', effort: 5 }, // duplicate within payload
      { name: '   ', effort: null }, // invalid (blank)
    ]);

    expect(result.error).toBeNull();
    expect(result.data).toMatchObject({ inserted: 2, skipped: 2, invalid: 1 });
    // One bulk insert, with ranks continuing after the existing max (4 → 5, 6).
    expect(insert).toHaveBeenCalledTimes(1);
    const rows = (insert.mock.calls as unknown as Array<Array<Array<{ rank: number }>>>)[0][0];
    expect(rows).toHaveLength(2);
    expect(rows.map((row) => row.rank)).toEqual([5, 6]);
  });

  it('importTasks persists tags/priority/due_date', async () => {
    const select = vi.fn().mockResolvedValue({ data: [], error: null });
    const insertSelect = vi.fn().mockResolvedValue({ data: [], error: null });
    const insert = vi.fn(() => ({ select: insertSelect }));
    from.mockImplementation(() => ({ select: vi.fn(() => ({ eq: select })), insert }));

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

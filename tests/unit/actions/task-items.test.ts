import { beforeEach, describe, expect, it, vi } from 'vitest';
import { addTaskItem, deleteTaskItem, reorderTaskItems, updateTaskItem } from '@/actions/task-items';

const from = vi.fn();
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => ({ auth: { getClaims: async () => ({ data: { claims: { sub: 'user-1' } }, error: null }) }, from }) }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));

/** Chainable, awaitable query mock that records eq() filters. */
function chain(result: unknown, eqs: Array<[string, unknown]> = []) {
  const node: Record<string, unknown> = {};
  for (const name of ['select', 'order', 'limit', 'update', 'delete']) node[name] = () => node;
  node.eq = (column: string, value: unknown) => { eqs.push([column, value]); return node; };
  node.single = async () => result;
  node.maybeSingle = async () => result;
  node.then = (resolve: (value: unknown) => unknown) => resolve(result);
  return node;
}

describe('addTaskItem', () => {
  beforeEach(() => from.mockReset());

  it('rejects blank and 201-char names before querying', async () => {
    expect((await addTaskItem('t', '  ')).error?.message).toMatch(/between 1 and 200/);
    expect((await addTaskItem('t', 'x'.repeat(201))).error?.message).toMatch(/between 1 and 200/);
    expect(from).not.toHaveBeenCalled();
  });

  it('appends at max position + 1 with the owner id', async () => {
    const insert = vi.fn<(arg: unknown) => unknown>(() => ({ select: () => ({ single: async () => ({ data: { id: 'i' }, error: null }) }) }));
    const eqs: Array<[string, unknown]> = [];
    from.mockImplementation(() => ({ select: () => chain({ data: { position: 4 }, error: null }, eqs), insert }));
    const result = await addTaskItem('t', ' step ');
    expect(result.data).toEqual({ id: 'i' });
    expect(insert).toHaveBeenCalledWith({ user_id: 'user-1', task_id: 't', name: 'step', position: 5 });
    expect(eqs).toContainEqual(['user_id', 'user-1']);
  });

  it('starts at position 0 and surfaces the 50-item limit error', async () => {
    const insert = vi.fn<(arg: unknown) => unknown>(() => ({ select: () => ({ single: async () => ({ data: null, error: new Error('A task can have at most 50 items') }) }) }));
    from.mockImplementation(() => ({ select: () => chain({ data: null, error: null }), insert }));
    const result = await addTaskItem('t', 'one');
    expect(insert).toHaveBeenCalledWith(expect.objectContaining({ position: 0 }));
    expect(result.error?.message).toMatch(/at most 50/);
  });
});

describe('updateTaskItem', () => {
  beforeEach(() => from.mockReset());

  it('validates the name, filters by owner and writes only name/is_done', async () => {
    expect((await updateTaskItem('i', { name: ' ' })).error?.message).toMatch(/between 1 and 200/);
    expect((await updateTaskItem('i', {})).error).toBeTruthy();
    expect(from).not.toHaveBeenCalled();
    const eqs: Array<[string, unknown]> = [];
    const update = vi.fn<(arg: unknown) => unknown>(() => chain({ data: { id: 'i' }, error: null }, eqs));
    from.mockImplementation(() => ({ update }));
    await updateTaskItem('i', { name: ' a ', is_done: true, position: 9, user_id: 'x' } as never);
    expect(update).toHaveBeenCalledWith({ name: 'a', is_done: true });
    expect(eqs).toEqual([['id', 'i'], ['user_id', 'user-1']]);
  });
});

describe('deleteTaskItem', () => {
  it('filters by id and owner', async () => {
    const eqs: Array<[string, unknown]> = [];
    from.mockImplementation(() => ({ delete: () => chain({ error: null }, eqs) }));
    expect((await deleteTaskItem('i')).error).toBeNull();
    expect(eqs).toEqual([['id', 'i'], ['user_id', 'user-1']]);
  });
});

describe('reorderTaskItems', () => {
  beforeEach(() => from.mockReset());

  it('rejects a set that differs from the stored items', async () => {
    from.mockImplementation(() => ({ select: () => chain({ data: [{ id: 'a' }, { id: 'b' }], error: null }) }));
    expect((await reorderTaskItems('t', ['a'])).error?.message).toMatch(/out of date/);
    expect((await reorderTaskItems('t', ['a', 'a'])).error?.message).toMatch(/Invalid/);
  });

  it('writes positions 0..n-1 scoped to the owner', async () => {
    const calls: Array<{ values: unknown; eqs: Array<[string, unknown]> }> = [];
    from.mockImplementation(() => ({
      select: () => chain({ data: [{ id: 'a' }, { id: 'b' }], error: null }),
      update: (values: unknown) => { const eqs: Array<[string, unknown]> = []; calls.push({ values, eqs }); return chain({ error: null }, eqs); },
    }));
    expect((await reorderTaskItems('t', ['b', 'a'])).error).toBeNull();
    expect(calls.map((c) => c.values)).toEqual([{ position: 0 }, { position: 1 }]);
    expect(calls[0].eqs).toEqual([['id', 'b'], ['task_id', 't'], ['user_id', 'user-1']]);
  });

  it('puts the old positions back when one of the writes fails', async () => {
    const stored = new Map([['a', 0], ['b', 1], ['c', 2]]);
    let failOnce = true;
    from.mockImplementation(() => ({
      select: () => chain({ data: [...stored].map(([id, position]) => ({ id, position })), error: null }),
      update: ({ position }: { position: number }) => {
        const eqs: Array<[string, unknown]> = [];
        const node = chain({ error: null }, eqs);
        node.then = (resolve: (value: unknown) => unknown) => {
          const filters = Object.fromEntries(eqs) as { id: string; user_id: string; position?: number };
          expect(filters.user_id).toBe('user-1');
          if (failOnce && filters.id === 'a') { failOnce = false; return resolve({ error: new Error('offline') }); }
          if (filters.position === undefined || stored.get(filters.id) === filters.position) stored.set(filters.id, position);
          return resolve({ error: null });
        };
        return node;
      },
    }));
    expect((await reorderTaskItems('t', ['c', 'a', 'b'])).error?.message).toBe('offline');
    expect(Object.fromEntries(stored)).toEqual({ a: 0, b: 1, c: 2 });
  });
});

import { describe, expect, it } from 'vitest';
import { HOME_LIST_TASK_LIMIT, loadHomeListTasks, loadListTasks } from '@/lib/tasks/load';

type Call = { table: string; ops: Array<[string, ...unknown[]]> };

function client(tables: Record<string, unknown[]>) {
  const calls: Call[] = [];
  const supabase = {
    from(table: string) {
      const call: Call = { table, ops: [] };
      calls.push(call);
      const node: Record<string, unknown> = {};
      for (const op of ['select', 'eq', 'in', 'lte', 'order', 'is', 'limit']) node[op] = (...args: unknown[]) => { call.ops.push([op, ...args]); return node; };
      node.then = (resolve: (value: unknown) => unknown) => resolve({ data: tables[table] ?? [], error: null });
      return node;
    },
  };
  return { supabase, calls };
}

const base = { user_id: 'u', effort: null, due_date: null, tags: [], priority: 'normal', is_manually_ranked: false, note: null, completed_at: null, created_at: '2026-11-01T00:00:00Z', updated_at: '2026-11-01T00:00:00Z' };
const item = (id: string, task_id: string, position: number) => ({ id, user_id: 'u', task_id, name: id, is_done: false, position, created_at: '', updated_at: '' });
const dayTask = { id: 'd1', user_id: 'u', name: 'A', task_date: '2026-11-10', type: 'yes_no', source_task_id: 'a', current_value: null, completed_time: null, submitted_at: null, completed_at: null, target_value: null, target_unit: null, created_at: '', updated_at: '' };
const state = (id: string, state_date: string, completed_at: string | null) => ({ id, task_id: 'd1', user_id: 'u', state_date, current_value: null, completed_time: null, submitted_at: completed_at, completed_at, note: null, created_at: '', updated_at: state_date });

describe('loadListTasks', () => {
  it('attaches items in position order and the latest state <= today to dayTask', async () => {
    const { supabase, calls } = client({
      tasks: [{ ...base, id: 'a', name: 'A', rank: 0 }, { ...base, id: 'b', name: 'B', rank: 1 }],
      task_items: [item('i2', 'a', 1), item('i1', 'a', 0), item('i3', 'b', 0)],
      day_tasks: [dayTask],
      day_task_states: [state('s1', '2026-11-10', null), state('s2', '2026-11-12', '2026-11-12T10:00:00Z')],
    });
    const result = await loadListTasks(supabase as never, 'u', '2026-11-15');
    expect(result.map((t) => t.id)).toEqual(['a', 'b']);
    expect(result[0].items.map((i) => i.id)).toEqual(['i1', 'i2']);
    expect(result[1].items.map((i) => i.id)).toEqual(['i3']);
    expect(result[0].dayTask).toMatchObject({ id: 'd1', completed_at: '2026-11-12T10:00:00Z', state_date: '2026-11-12' });
    expect(result[1].dayTask).toBeNull();
    // one query per table, no N+1; states bounded by today
    expect(calls.map((c) => c.table)).toEqual(['tasks', 'task_items', 'day_tasks', 'day_task_states']);
    expect(calls[3].ops).toContainEqual(['lte', 'state_date', '2026-11-15']);
    expect(calls[1].ops).toContainEqual(['in', 'task_id', ['a', 'b']]);
  });

  it('skips follow-up queries when there are no tasks', async () => {
    const { supabase, calls } = client({ tasks: [] });
    expect(await loadListTasks(supabase as never, 'u', '2026-11-15')).toEqual([]);
    expect(calls).toHaveLength(1);
  });

  it('throws when a query fails', async () => {
    const supabase = { from: () => { const n: Record<string, unknown> = {}; for (const op of ['select', 'eq', 'order']) n[op] = () => n; n.then = (r: (v: unknown) => unknown) => r({ data: null, error: new Error('boom') }); return n; } };
    await expect(loadListTasks(supabase as never, 'u', '2026-11-15')).rejects.toThrow('boom');
  });
});

describe('loadHomeListTasks', () => {
  it('reads only open tasks in list order, bounded, with details for just those ids', async () => {
    const { supabase, calls } = client({
      tasks: [{ ...base, id: 'a', name: 'A', rank: 0 }, { ...base, id: 'b', name: 'B', rank: 1 }],
      task_items: [item('i2', 'a', 1), item('i1', 'a', 0)],
      day_tasks: [dayTask],
      day_task_states: [state('s2', '2026-11-12', '2026-11-12T10:00:00Z')],
    });
    const result = await loadHomeListTasks(supabase as never, 'u', '2026-11-15');
    expect(result.map((t) => t.id)).toEqual(['a', 'b']);
    expect(result[0].items.map((i) => i.id)).toEqual(['i1', 'i2']);
    expect(result[0].dayTask).toMatchObject({ id: 'd1', completed_at: '2026-11-12T10:00:00Z' });
    expect(calls.map((c) => c.table)).toEqual(['tasks', 'task_items', 'day_tasks', 'day_task_states']);
    expect(calls[0].ops).toEqual([
      ['select', '*'], ['eq', 'user_id', 'u'], ['is', 'completed_at', null], ['order', 'rank'], ['order', 'created_at'], ['limit', HOME_LIST_TASK_LIMIT],
    ]);
    expect(HOME_LIST_TASK_LIMIT).toBeGreaterThan(5);
    expect(HOME_LIST_TASK_LIMIT).toBeLessThanOrEqual(50);
    for (const call of calls) expect(call.ops).toContainEqual(['eq', 'user_id', 'u']);
    expect(calls[1].ops).toContainEqual(['in', 'task_id', ['a', 'b']]);
    expect(calls[2].ops).toContainEqual(['in', 'source_task_id', ['a', 'b']]);
    expect(calls[3].ops).toContainEqual(['in', 'task_id', ['d1']]);
  });

  it('skips follow-up queries when there are no open tasks', async () => {
    const { supabase, calls } = client({ tasks: [] });
    expect(await loadHomeListTasks(supabase as never, 'u', '2026-11-15')).toEqual([]);
    expect(calls).toHaveLength(1);
  });

  it('throws when a query fails', async () => {
    const supabase = { from: () => { const n: Record<string, unknown> = {}; for (const op of ['select', 'eq', 'is', 'order', 'limit']) n[op] = () => n; n.then = (r: (v: unknown) => unknown) => r({ data: null, error: { message: 'boom' } }); return n; } };
    await expect(loadHomeListTasks(supabase as never, 'u', '2026-11-15')).rejects.toThrow('boom');
  });
});

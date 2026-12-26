import { describe, expect, it } from 'vitest';
import { HOME_LIST_TASK_LIMIT, loadHomeListTasks, loadListTasks } from '@/lib/tasks/load';

type Call = { table: string; ops: Array<[string, ...unknown[]]> };

/** Answers like the API: `in` filters, `range` windows, and never more than 1000 rows per response. */
function client(tables: Record<string, unknown[]>) {
  const calls: Call[] = [];
  const supabase = {
    from(table: string) {
      const call: Call = { table, ops: [] };
      calls.push(call);
      const node: Record<string, unknown> = {};
      for (const op of ['select', 'eq', 'in', 'lte', 'order', 'is', 'range']) node[op] = (...args: unknown[]) => { call.ops.push([op, ...args]); return node; };
      node.then = (resolve: (value: unknown) => unknown) => {
        let data = (tables[table] ?? []) as Array<Record<string, unknown>>;
        for (const [op, column, ids] of call.ops) if (op === 'in') data = data.filter((row) => (ids as unknown[]).includes(row[column as string]));
        const [, start, end] = call.ops.find(([op]) => op === 'range') as [string, number, number];
        return resolve({ data: data.slice(start, Math.min(end + 1, start + 1000)), error: null });
      };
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

  it('reads tasks, items and states past the 1000-row response cap', async () => {
    const tasks = Array.from({ length: 1001 }, (_, index) => ({ ...base, id: `t${index}`, name: `T${index}`, rank: index }));
    const days = Array.from({ length: 1001 }, (_, index) => new Date(Date.UTC(2024, 0, 1 + index)).toISOString().slice(0, 10));
    const last = days[days.length - 1];
    const { supabase } = client({
      tasks,
      task_items: tasks.slice(0, 250).flatMap((task) => Array.from({ length: 5 }, (_, position) => item(`${task.id}-${position}`, task.id, position))),
      day_tasks: [{ ...dayTask, source_task_id: 't1000', task_date: days[0] }],
      day_task_states: days.map((day) => state(day, day, day === last ? `${day}T10:00:00Z` : null)),
    });
    const result = await loadListTasks(supabase as never, 'u', last);
    expect(result).toHaveLength(1001);
    expect(result.slice(0, 250).every((task) => task.items.length === 5)).toBe(true);
    expect(result[1000].dayTask).toMatchObject({ state_date: last, completed_at: `${last}T10:00:00Z` });
  });

  it('skips follow-up queries when there are no tasks', async () => {
    const { supabase, calls } = client({ tasks: [] });
    expect(await loadListTasks(supabase as never, 'u', '2026-11-15')).toEqual([]);
    expect(calls).toHaveLength(1);
  });

  it('throws when a query fails', async () => {
    const supabase = { from: () => { const n: Record<string, unknown> = {}; for (const op of ['select', 'eq', 'order', 'range']) n[op] = () => n; n.then = (r: (v: unknown) => unknown) => r({ data: null, error: new Error('boom') }); return n; } };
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
      ['select', '*'], ['eq', 'user_id', 'u'], ['is', 'completed_at', null], ['order', 'rank'], ['order', 'created_at'], ['order', 'id'], ['range', 0, HOME_LIST_TASK_LIMIT - 1],
    ]);
    expect(HOME_LIST_TASK_LIMIT).toBeGreaterThan(5);
    expect(HOME_LIST_TASK_LIMIT).toBeLessThanOrEqual(50);
    for (const call of calls) expect(call.ops).toContainEqual(['eq', 'user_id', 'u']);
    expect(calls[1].ops).toContainEqual(['in', 'task_id', ['a', 'b']]);
    expect(calls[2].ops).toContainEqual(['in', 'source_task_id', ['a', 'b']]);
    expect(calls[3].ops).toContainEqual(['in', 'task_id', ['d1']]);
  });

  describe('when the first tasks cannot be shown', () => {
    const TODAY_KEY = '2026-11-15';
    const plain = (count: number, rank: number) => Array.from({ length: count }, (_, index) => ({ ...base, id: `p${rank + index}`, name: 'Plain', rank: rank + index }));
    const linked = (count: number, task_date: string, done: boolean) => {
      const tasks = Array.from({ length: count }, (_, index) => ({ ...base, id: `l${index}`, name: 'Linked', rank: index }));
      return {
        tasks,
        day_tasks: tasks.map((task) => ({ ...dayTask, id: `d-${task.id}`, source_task_id: task.id, task_date })),
        day_task_states: done ? tasks.map((task) => ({ ...state(`s-${task.id}`, '2026-11-12', '2026-11-12T10:00:00Z'), task_id: `d-${task.id}` })) : [],
      };
    };

    it.each([
      ['done on their day', '2026-11-12', true],
      ['already on Home’s day list', TODAY_KEY, false],
    ])('reads on past tasks %s until there are enough open ones', async (_label, taskDate, done) => {
      const first = linked(HOME_LIST_TASK_LIMIT, taskDate, done);
      const { supabase, calls } = client({ ...first, tasks: [...first.tasks, ...plain(5, 100)] });
      const result = await loadHomeListTasks(supabase as never, 'u', TODAY_KEY);
      expect(result.filter((task) => !task.dayTask).map((task) => task.id)).toEqual(['p100', 'p101', 'p102', 'p103', 'p104']);
      expect(calls.filter((call) => call.table === 'tasks')).toHaveLength(2);
    });

    it('sends only showable tasks from the later pages, and stops when the tasks run out', async () => {
      const first = linked(200, '2026-11-12', true);
      const { supabase, calls } = client({ ...first, tasks: [...first.tasks, ...plain(2, 300)] });
      const result = await loadHomeListTasks(supabase as never, 'u', TODAY_KEY);
      expect(result).toHaveLength(HOME_LIST_TASK_LIMIT + 2);
      expect(result.slice(-2).map((task) => task.id)).toEqual(['p300', 'p301']);
      expect(calls.filter((call) => call.table === 'tasks')).toHaveLength(3);
    });

    it('stops after one page when it holds enough', async () => {
      const { supabase, calls } = client({ tasks: plain(60, 0) });
      expect(await loadHomeListTasks(supabase as never, 'u', TODAY_KEY)).toHaveLength(HOME_LIST_TASK_LIMIT);
      expect(calls.filter((call) => call.table === 'tasks')).toHaveLength(1);
    });
  });

  it('skips follow-up queries when there are no open tasks', async () => {
    const { supabase, calls } = client({ tasks: [] });
    expect(await loadHomeListTasks(supabase as never, 'u', '2026-11-15')).toEqual([]);
    expect(calls).toHaveLength(1);
  });

  it('throws when a query fails', async () => {
    const supabase = { from: () => { const n: Record<string, unknown> = {}; for (const op of ['select', 'eq', 'is', 'order', 'range']) n[op] = () => n; n.then = (r: (v: unknown) => unknown) => r({ data: null, error: { message: 'boom' } }); return n; } };
    await expect(loadHomeListTasks(supabase as never, 'u', '2026-11-15')).rejects.toThrow('boom');
  });
});

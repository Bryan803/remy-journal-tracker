import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { revalidatePath } from 'next/cache';
import {
  completeDayTaskAtTime,
  createDayTask,
  deleteDayTask,
  setDayTaskCompleted,
  updateDayTask,
  updateDayTaskNote,
  updateDayTaskProgress,
} from '@/actions/day-tasks';

const from = vi.fn();
const rpc = vi.fn();
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => ({ auth: { getClaims: async () => ({ data: { claims: { sub: 'user-1' } }, error: null }) }, from, rpc }) }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));

type Result = { data: unknown; error: unknown };

const today = '2026-11-16';
const rows: Record<string, Record<string, unknown>> = {
  yes_no: { id: 'day-1', user_id: 'user-1', name: 'Task', task_date: today, type: 'yes_no', target_value: null, target_unit: null },
  track: { id: 'day-1', user_id: 'user-1', name: 'Task', task_date: today, type: 'track', target_value: 3, target_unit: 'times' },
  time: { id: 'day-1', user_id: 'user-1', name: 'Task', task_date: today, type: 'time', target_value: null, target_unit: null },
};
const stateRow = { id: 'state-1', task_id: 'day-1', user_id: 'user-1', state_date: today, current_value: null, completed_time: null, submitted_at: null, completed_at: null, note: null };

/** Every query resolves to the given result per table; `fail` makes day_tasks queries error. */
function mockTables(type: keyof typeof rows, fail = false) {
  from.mockImplementation((table: string) => {
    const result: Result = table === 'profiles'
      ? { data: { timezone: 'UTC' }, error: null }
      : table === 'day_tasks'
        ? (fail ? { data: null, error: { message: 'boom' } } : { data: rows[type], error: null })
        : { data: stateRow, error: null };
    const chain: unknown = new Proxy({}, {
      get(_target, prop) {
        if (prop === 'then') return (resolve: (v: Result) => unknown, reject: (e: unknown) => unknown) => Promise.resolve(result).then(resolve, reject);
        return () => chain;
      },
    });
    return chain;
  });
}

beforeEach(() => {
  from.mockReset();
  rpc.mockReset();
  vi.mocked(revalidatePath).mockClear();
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-11-16T12:00:00Z'));
});
afterEach(() => vi.useRealTimers());

describe('day-task actions revalidate Home, the planner and the Tasks page', () => {
  const cases: Array<[string, keyof typeof rows, () => Promise<{ error: unknown }>]> = [
    ['createDayTask', 'yes_no', () => createDayTask({ name: 'Task', taskDate: today, type: 'yes_no' })],
    ['updateDayTask', 'yes_no', () => updateDayTask('day-1', { name: 'Task', taskDate: '2026-11-18' })],
    ['updateDayTaskProgress', 'track', () => updateDayTaskProgress('day-1', today, 2)],
    ['completeDayTaskAtTime', 'time', () => completeDayTaskAtTime('day-1', today, '08:30')],
    ['setDayTaskCompleted', 'yes_no', () => setDayTaskCompleted('day-1', today, true)],
    ['updateDayTaskNote', 'yes_no', () => updateDayTaskNote('day-1', today, 'note')],
  ];

  it.each(cases)('%s revalidates Home, /planner and /tasks on success', async (_name, type, run) => {
    mockTables(type);
    const result = await run();
    expect(result.error).toBeFalsy();
    expect(vi.mocked(revalidatePath).mock.calls.map(([path]) => path).sort()).toEqual(['/', '/day/[date]', '/planner', '/stats', '/tasks', '/tasks/history']);
  });

  it.each(cases)('%s does not revalidate on failure', async (_name, type, run) => {
    mockTables(type, true);
    const result = await run();
    expect(result.error).toBeTruthy();
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it('deleteDayTask revalidates Home, /planner and /tasks', async () => {
    mockTables('yes_no');
    const result = await deleteDayTask('day-1');
    expect(result.error).toBeFalsy();
    expect(vi.mocked(revalidatePath).mock.calls.map(([path]) => path).sort()).toEqual(['/', '/day/[date]', '/planner', '/stats', '/tasks', '/tasks/history']);
  });

  it('deleteDayTask does not revalidate on failure', async () => {
    mockTables('yes_no', true);
    await deleteDayTask('day-1');
    expect(revalidatePath).not.toHaveBeenCalled();
  });
});

describe('updateDayTask rename sync to the linked list task', () => {
  type Call = { table: string; method: string; args: unknown[] };
  /** Each `from(table)` takes the next queued result for that table and records its calls. */
  function queue(results: Record<string, Result[]>) {
    const calls: Call[] = [];
    from.mockImplementation((table: string) => {
      const result = results[table]?.shift() ?? { data: null, error: null };
      const chain: unknown = new Proxy({}, {
        get(_target, prop) {
          if (prop === 'then') return (resolve: (v: Result) => unknown, reject: (e: unknown) => unknown) => Promise.resolve(result).then(resolve, reject);
          return (...args: unknown[]) => { calls.push({ table, method: String(prop), args }); return chain; };
        },
      });
      return chain;
    });
    return calls;
  }
  const LONG = 'Plan the quarterly review with the whole team and book a room for it, then send the agenda out early';
  const SHORT = `${LONG.slice(0, 79).trimEnd()}…`;
  const linked = { ...rows.yes_no, name: 'Write report', source_task_id: 'task-1' };
  const taskUpdate = (calls: Call[]) => calls.find((call) => call.table === 'tasks' && call.method === 'update');

  it('renames the list task too, scoped to the user', async () => {
    const calls = queue({
      day_tasks: [{ data: linked, error: null }, { data: { ...linked, name: 'Write the report' }, error: null }],
      tasks: [{ data: { name: 'Write report' }, error: null }, { data: null, error: null }],
    });
    const result = await updateDayTask('day-1', { name: 'Write the report', taskDate: today });
    expect(result.error).toBeNull();
    expect(result.data).toMatchObject({ name: 'Write the report' });
    expect(taskUpdate(calls)?.args[0]).toEqual({ name: 'Write the report' });
    const taskCalls = calls.filter((call) => call.table === 'tasks');
    expect(taskCalls).toContainEqual({ table: 'tasks', method: 'eq', args: ['id', 'task-1'] });
    expect(taskCalls.filter((call) => call.method === 'eq' && call.args[0] === 'user_id').length).toBe(2);
    expect(taskCalls.every((call) => call.method !== 'eq' || call.args[0] !== 'user_id' || call.args[1] === 'user-1')).toBe(true);
    expect(revalidatePath).toHaveBeenCalledWith('/tasks');
  });

  it('leaves the list task alone when the name is unchanged', async () => {
    queue({ day_tasks: [{ data: linked, error: null }, { data: { ...linked, task_date: '2026-11-18' }, error: null }] });
    const result = await updateDayTask('day-1', { name: 'Write report', taskDate: '2026-11-18' });
    expect(result.error).toBeNull();
    expect(from.mock.calls.every(([table]) => table === 'day_tasks')).toBe(true);
  });

  it('leaves the list task alone for an unlinked day task', async () => {
    queue({ day_tasks: [{ data: { ...rows.yes_no, source_task_id: null }, error: null }, { data: rows.yes_no, error: null }] });
    const result = await updateDayTask('day-1', { name: 'Renamed', taskDate: today });
    expect(result.error).toBeNull();
    expect(from.mock.calls.every(([table]) => table === 'day_tasks')).toBe(true);
  });

  it('never truncates a long list name to the shortened day name', async () => {
    const calls = queue({
      day_tasks: [{ data: { ...linked, name: LONG }, error: null }, { data: { ...linked, name: SHORT }, error: null }],
      tasks: [{ data: { name: LONG }, error: null }],
    });
    const result = await updateDayTask('day-1', { name: SHORT, taskDate: today });
    expect(result.error).toBeNull();
    expect(taskUpdate(calls)).toBeUndefined();
  });

  it('fixes the list task when the same edit is saved again after its rename failed', async () => {
    const renamed = { ...linked, name: 'Write the report' };
    const calls = queue({
      day_tasks: [{ data: renamed, error: null }, { data: renamed, error: null }],
      tasks: [{ data: { name: 'Write report' }, error: null }, { data: null, error: null }],
    });
    const result = await updateDayTask('day-1', { name: 'Write the report', taskDate: today });
    expect(result.error).toBeNull();
    expect(taskUpdate(calls)?.args[0]).toEqual({ name: 'Write the report' });
  });

  it('keeps the day rename and returns a clear error when the list rename fails', async () => {
    queue({
      day_tasks: [{ data: linked, error: null }, { data: { ...linked, name: 'Write the report' }, error: null }],
      tasks: [{ data: { name: 'Write report' }, error: null }, { data: null, error: { message: 'boom' } }],
    });
    const result = await updateDayTask('day-1', { name: 'Write the report', taskDate: today });
    expect(result.data).toMatchObject({ name: 'Write the report' });
    expect(result.error?.message).toBe('Renamed on this day, but not in your Tasks list. Try again.');
    expect(revalidatePath).toHaveBeenCalledWith('/tasks');
  });
});

describe('progress on a day task dated after the write date goes through save_day_task_state', () => {
  type Call = { table: string; method: string; args: unknown[] };
  const future = '2026-11-21';
  const past = '2026-11-14';
  const now = '2026-11-16T12:00:00.000Z';

  /** day_tasks reads return `task`; there is no prior state; profiles return `timezone`; every call is recorded. */
  function mockTask(task: Record<string, unknown>, timezone = 'UTC') {
    const calls: Call[] = [];
    from.mockImplementation((table: string) => {
      const result: Result = table === 'profiles'
        ? { data: { timezone }, error: null }
        : table === 'day_tasks' ? { data: task, error: null } : { data: table === 'day_task_states' ? stateRow : null, error: null };
      const chain: unknown = new Proxy({}, {
        get(_target, prop) {
          if (prop === 'then') return (resolve: (v: Result) => unknown, reject: (e: unknown) => unknown) => Promise.resolve(result).then(resolve, reject);
          if (prop === 'maybeSingle' && table !== 'profiles') return () => Promise.resolve({ data: null, error: null });
          return (...args: unknown[]) => { calls.push({ table, method: String(prop), args }); return chain; };
        },
      });
      return chain;
    });
    return calls;
  }
  /** The RPC answers with the task (moved to the write date when `moved`) and the saved state row. */
  function rpcSaves(task: Record<string, unknown>, moved: boolean, state: Record<string, unknown> = {}) {
    rpc.mockImplementation(async (_name: string, args: Record<string, unknown>) => ({
      data: {
        task: moved ? { ...task, task_date: args.p_state_date } : task,
        state: { ...stateRow, state_date: args.p_state_date, current_value: args.p_current_value, completed_time: args.p_completed_time, submitted_at: args.p_submitted_at, completed_at: args.p_completed_at, updated_at: now, ...state },
      },
      error: null,
    }));
  }
  const stateUpserts = (calls: Call[]) => calls.filter((call) => call.table === 'day_task_states' && call.method === 'upsert');
  const rpcArgs = (over: Record<string, unknown>) => ({
    p_task_id: 'day-1', p_state_date: today, p_today: today, p_current_value: null, p_completed_time: null, p_submitted_at: now, p_completed_at: null, ...over,
  });

  it('a yes/no tick today on a future task sends today and returns the moved task done', async () => {
    const task = { ...rows.yes_no, task_date: future };
    const calls = mockTask(task);
    rpcSaves(task, true);
    const result = await setDayTaskCompleted('day-1', today, true);
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(rpc).toHaveBeenCalledWith('save_day_task_state', rpcArgs({ p_completed_at: now }));
    expect(stateUpserts(calls)).toEqual([]);
    expect(result.error).toBeNull();
    expect(result.data).toMatchObject({ id: 'day-1', task_date: today, state_date: today, completed_at: now });
    expect(vi.mocked(revalidatePath).mock.calls.map(([path]) => path).sort()).toEqual(['/', '/day/[date]', '/planner', '/stats', '/tasks', '/tasks/history']);
  });

  it('a time entered today on a future task sends today and returns the moved task done', async () => {
    const task = { ...rows.time, task_date: future };
    mockTask(task);
    rpcSaves(task, true, { completed_time: '08:30:00' });
    const result = await completeDayTaskAtTime('day-1', today, '08:30');
    expect(rpc).toHaveBeenCalledWith('save_day_task_state', rpcArgs({ p_completed_time: '08:30', p_completed_at: now }));
    expect(result.data).toMatchObject({ task_date: today, completed_time: '08:30:00' });
  });

  it('a completing track value today sends the value with its completion moment', async () => {
    const task = { ...rows.track, task_date: future };
    mockTask(task);
    rpcSaves(task, true);
    const result = await updateDayTaskProgress('day-1', today, 3);
    expect(rpc).toHaveBeenCalledWith('save_day_task_state', rpcArgs({ p_current_value: 3, p_completed_at: now }));
    expect(result.data).toMatchObject({ task_date: today, current_value: 3 });
  });

  it('partial track progress on a future task goes through the RPC and keeps the task on its date', async () => {
    const task = { ...rows.track, task_date: future };
    const calls = mockTask(task);
    rpcSaves(task, false);
    const result = await updateDayTaskProgress('day-1', today, 2);
    expect(rpc).toHaveBeenCalledWith('save_day_task_state', rpcArgs({ p_current_value: 2 }));
    expect(stateUpserts(calls)).toEqual([]);
    expect(result.data).toMatchObject({ task_date: future, current_value: 2, state_date: today });
  });

  it('a completing write for a past day sends that day and the real today, and the task keeps its date', async () => {
    const task = { ...rows.yes_no, task_date: future };
    mockTask(task);
    rpcSaves(task, false);
    const result = await setDayTaskCompleted('day-1', past, true);
    expect(rpc).toHaveBeenCalledWith('save_day_task_state', rpcArgs({ p_state_date: past, p_completed_at: now }));
    expect(result.data).toMatchObject({ task_date: future, state_date: past, completed_at: now });
  });

  it('takes today from the profile time zone, not UTC', async () => {
    // 12:00 UTC on 11-16 is already 11-17 in Kiritimati (UTC+14), so 11-16 is a past day there.
    const task = { ...rows.yes_no, task_date: future };
    mockTask(task, 'Pacific/Kiritimati');
    rpcSaves(task, false);
    await setDayTaskCompleted('day-1', today, true);
    expect(rpc).toHaveBeenCalledWith('save_day_task_state', rpcArgs({ p_today: '2026-11-17', p_completed_at: now }));
  });

  it('an untick of a future-dated task goes through the RPC, which leaves it on its date', async () => {
    const task = { ...rows.yes_no, task_date: future };
    mockTask(task);
    rpcSaves(task, false);
    const result = await setDayTaskCompleted('day-1', today, false);
    expect(rpc).toHaveBeenCalledWith('save_day_task_state', rpcArgs({}));
    expect(result.data).toMatchObject({ task_date: future, completed_at: null });
  });

  it.each([
    ['dated the write date', today],
    ['carried over from an earlier date', '2026-11-10'],
  ])('a task %s keeps the plain upsert and never calls the RPC', async (_label, taskDate) => {
    const calls = mockTask({ ...rows.yes_no, task_date: taskDate });
    const result = await setDayTaskCompleted('day-1', today, true);
    expect(rpc).not.toHaveBeenCalled();
    expect(stateUpserts(calls)).toHaveLength(1);
    expect(stateUpserts(calls)[0].args[0]).toMatchObject({ task_id: 'day-1', state_date: today, completed_at: now });
    expect(result.error).toBeNull();
  });

  it('a same-day track or time write keeps the plain upsert', async () => {
    mockTask(rows.track);
    await updateDayTaskProgress('day-1', today, 3);
    mockTask(rows.time);
    await completeDayTaskAtTime('day-1', today, '07:00');
    expect(rpc).not.toHaveBeenCalled();
  });

  it('rejects a future write date before calling the RPC', async () => {
    mockTask({ ...rows.yes_no, task_date: future });
    const result = await setDayTaskCompleted('day-1', '2026-11-17', true);
    expect(result.error).toEqual(new Error('Future dates are planning-only.'));
    expect(rpc).not.toHaveBeenCalled();
  });

  it.each([
    ['setDayTaskCompleted', 'yes_no', () => setDayTaskCompleted('day-1', today, true)],
    ['updateDayTaskProgress', 'track', () => updateDayTaskProgress('day-1', today, 2)],
    ['completeDayTaskAtTime', 'time', () => completeDayTaskAtTime('day-1', today, '08:30')],
  ] as const)('%s returns the RPC error, no data, and does not revalidate', async (_name, type, run) => {
    mockTask({ ...rows[type], task_date: future });
    const error = { message: 'Task not found' };
    rpc.mockResolvedValue({ data: null, error });
    const result = await run();
    expect(result.data).toBeNull();
    expect(result.error).toBe(error);
    expect(revalidatePath).not.toHaveBeenCalled();
  });
});

describe('updateDayTaskNote changes only the note', () => {
  type Call = { method: string; args: unknown[] };
  const recorded = { ...stateRow, current_value: 7, submitted_at: '2026-11-16T08:00:00Z' };

  /** day_task_states answers the queued results in order, one per query; every call on it is recorded. */
  function mockStates(states: Result[]) {
    const calls: Call[] = [];
    from.mockImplementation((table: string) => {
      const isState = table === 'day_task_states';
      const result: Result = table === 'profiles' ? { data: { timezone: 'UTC' }, error: null }
        : isState ? states.shift() ?? { data: null, error: null } : { data: rows.track, error: null };
      const chain: unknown = new Proxy({}, {
        get(_target, prop) {
          if (prop === 'then') return (resolve: (v: Result) => unknown, reject: (e: unknown) => unknown) => Promise.resolve(result).then(resolve, reject);
          return (...args: unknown[]) => { if (isState) calls.push({ method: String(prop), args }); return chain; };
        },
      });
      return chain;
    });
    return calls;
  }
  const writes = (calls: Call[]) => calls.filter((call) => ['insert', 'upsert', 'update'].includes(call.method));

  it('updates only the note of the row for that day', async () => {
    const calls = mockStates([{ data: recorded, error: null }, { data: { ...recorded, note: 'hi' }, error: null }]);
    const result = await updateDayTaskNote('day-1', today, 'hi');
    expect(writes(calls)).toEqual([{ method: 'update', args: [{ note: 'hi' }] }]);
    expect(calls).toContainEqual({ method: 'eq', args: ['state_date', today] });
    expect(calls).toContainEqual({ method: 'eq', args: ['user_id', 'user-1'] });
    expect(result.data).toMatchObject({ current_value: 7, note: 'hi' });
  });

  it('adds a missing day row without overwriting, carrying the progress, then sets the note', async () => {
    const earlier = { ...recorded, state_date: '2026-11-15' };
    const calls = mockStates([{ data: earlier, error: null }, { data: null, error: null }, { data: { ...recorded, note: 'hi' }, error: null }]);
    await updateDayTaskNote('day-1', today, 'hi');
    const [insert, update] = writes(calls);
    expect(insert.args).toEqual([
      expect.objectContaining({ task_id: 'day-1', user_id: 'user-1', state_date: today, current_value: 7, submitted_at: earlier.submitted_at }),
      { onConflict: 'task_id,state_date', ignoreDuplicates: true },
    ]);
    expect(insert.args[0]).not.toHaveProperty('note');
    expect(update).toEqual({ method: 'update', args: [{ note: 'hi' }] });
  });

  it('saves nothing when the state cannot be read', async () => {
    const calls = mockStates([{ data: null, error: { message: 'timeout' } }]);
    const result = await updateDayTaskNote('day-1', today, 'hi');
    expect(result.error).toEqual({ message: 'timeout' });
    expect(writes(calls)).toEqual([]);
    expect(revalidatePath).not.toHaveBeenCalled();
  });
});

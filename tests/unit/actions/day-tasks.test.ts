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
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => ({ auth: { getClaims: async () => ({ data: { claims: { sub: 'user-1' } }, error: null }) }, from }) }));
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
  vi.mocked(revalidatePath).mockClear();
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-11-16T12:00:00Z'));
});
afterEach(() => vi.useRealTimers());

describe('day-task actions revalidate the Tasks page', () => {
  const cases: Array<[string, keyof typeof rows, () => Promise<{ error: unknown }>]> = [
    ['createDayTask', 'yes_no', () => createDayTask({ name: 'Task', taskDate: today, type: 'yes_no' })],
    ['updateDayTask', 'yes_no', () => updateDayTask('day-1', { name: 'Task', taskDate: '2026-11-18' })],
    ['updateDayTaskProgress', 'track', () => updateDayTaskProgress('day-1', today, 2)],
    ['completeDayTaskAtTime', 'time', () => completeDayTaskAtTime('day-1', today, '08:30')],
    ['setDayTaskCompleted', 'yes_no', () => setDayTaskCompleted('day-1', today, true)],
    ['updateDayTaskNote', 'yes_no', () => updateDayTaskNote('day-1', today, 'note')],
  ];

  it.each(cases)('%s revalidates /tasks on success', async (_name, type, run) => {
    mockTables(type);
    const result = await run();
    expect(result.error).toBeFalsy();
    expect(revalidatePath).toHaveBeenCalledWith('/tasks');
  });

  it.each(cases)('%s does not revalidate on failure', async (_name, type, run) => {
    mockTables(type, true);
    const result = await run();
    expect(result.error).toBeTruthy();
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it('deleteDayTask revalidates Home and Tasks', async () => {
    mockTables('yes_no');
    const result = await deleteDayTask('day-1');
    expect(result.error).toBeFalsy();
    expect(revalidatePath).toHaveBeenCalledWith('/');
    expect(revalidatePath).toHaveBeenCalledWith('/tasks');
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

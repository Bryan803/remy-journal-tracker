import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { revalidatePath } from 'next/cache';
import { rescheduleTask, scheduleTask, setTaskCompleted, unscheduleTask, updateTask } from '@/actions/tasks';

const from = vi.fn();
const rpc = vi.fn();
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => ({ auth: { getClaims: async () => ({ data: { claims: { sub: 'user-1' } }, error: null }) }, from, rpc }) }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));

type Result = { data: unknown; error: unknown };
type Call = { table: string; method: string; args: unknown[] };

/** Chainable, awaitable query mock. Each `from(table)` takes the next queued result for that table. */
function mockTables(results: Record<string, Result[]>) {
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

const LONG_NAME = `${'Plan the quarterly review with the whole team'} and book a room for it, then send the agenda out early`;
const SHORT_NAME = `${LONG_NAME.slice(0, 79).trimEnd()}…`;

const linkedDayTask = { id: 'day-1', user_id: 'user-1', name: 'Write report', task_date: '2026-11-18', type: 'yes_no', target_value: null, target_unit: null, source_task_id: 'task-1' };

beforeEach(() => {
  from.mockReset();
  rpc.mockReset();
  vi.mocked(revalidatePath).mockClear();
});
afterEach(() => vi.useRealTimers());

describe('setTaskCompleted', () => {
  it("passes today's date in the profile time zone to the RPC", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-16T18:30:00Z'));
    mockTables({ profiles: [{ data: { timezone: 'Asia/Jakarta' }, error: null }] });
    rpc.mockResolvedValue({ data: null, error: null });

    const result = await setTaskCompleted('task-1', true);

    expect(result.error).toBeNull();
    expect(rpc).toHaveBeenCalledWith('set_list_task_completed', { p_task_id: 'task-1', p_today: '2026-11-17', p_completed: true });
    expect(revalidatePath).toHaveBeenCalledWith('/tasks');
    expect(revalidatePath).toHaveBeenCalledWith('/');
  });

  it('falls back to UTC when the profile has no time zone', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-16T18:30:00Z'));
    mockTables({ profiles: [{ data: null, error: null }] });
    rpc.mockResolvedValue({ data: null, error: null });

    await setTaskCompleted('task-1', false);

    expect(rpc).toHaveBeenCalledWith('set_list_task_completed', { p_task_id: 'task-1', p_today: '2026-11-16', p_completed: false });
  });

  it('returns the RPC error for a linked tracked task and writes nothing else', async () => {
    const calls = mockTables({ profiles: [{ data: { timezone: 'UTC' }, error: null }] });
    rpc.mockResolvedValue({ data: null, error: { message: 'Open this task on its day to update it' } });

    const result = await setTaskCompleted('task-1', true);

    expect(result.error?.message).toBe('Open this task on its day to update it');
    expect(result.data).toBeNull();
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(from.mock.calls.map(([table]) => table)).toEqual(['profiles']);
    expect(calls.some((call) => ['insert', 'update', 'upsert', 'delete'].includes(call.method))).toBe(false);
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it('rejects a non-boolean completed flag before any query', async () => {
    const result = await setTaskCompleted('task-1', 'yes' as never);
    expect(result.error).toBeTruthy();
    expect(from).not.toHaveBeenCalled();
    expect(rpc).not.toHaveBeenCalled();
  });
});

describe('scheduleTask', () => {
  it.each([undefined, 0, -2, Number.NaN])('rejects a track input with target %s before calling the RPC', async (targetValue) => {
    const result = await scheduleTask('task-1', { taskDate: '2026-11-18', type: 'track', targetValue });
    expect(result.error?.message).toMatch(/positive target/i);
    expect(rpc).not.toHaveBeenCalled();
    expect(from).not.toHaveBeenCalled();
  });

  it('rejects an invalid date or type before calling the RPC', async () => {
    expect((await scheduleTask('task-1', { taskDate: '2026-02-31', type: 'yes_no' })).error).toBeTruthy();
    expect((await scheduleTask('task-1', { taskDate: '2026-11-18', type: 'habit' as never })).error).toBeTruthy();
    expect(rpc).not.toHaveBeenCalled();
  });

  it('schedules a yes/no task without a target and returns the day task', async () => {
    rpc.mockResolvedValue({ data: linkedDayTask, error: null });

    const result = await scheduleTask('task-1', { taskDate: '2026-11-18', type: 'yes_no', targetValue: 5, targetUnit: 'pages' });

    expect(rpc).toHaveBeenCalledWith('schedule_list_task', { p_task_id: 'task-1', p_task_date: '2026-11-18', p_type: 'yes_no', p_target_value: null, p_target_unit: null });
    expect(result).toEqual({ data: linkedDayTask, error: null });
    expect(revalidatePath).toHaveBeenCalledWith('/tasks');
    expect(revalidatePath).toHaveBeenCalledWith('/');
  });

  it('rounds a track target to 2 dp and defaults the unit', async () => {
    rpc.mockResolvedValue({ data: { ...linkedDayTask, type: 'track' }, error: null });
    await scheduleTask('task-1', { taskDate: '2026-11-18', type: 'track', targetValue: 2.345 });
    expect(rpc).toHaveBeenCalledWith('schedule_list_task', expect.objectContaining({ p_type: 'track', p_target_value: 2.35, p_target_unit: 'times' }));
  });

  it('shortens a list-task name over 80 characters on the day copy', async () => {
    rpc.mockResolvedValue({ data: { ...linkedDayTask, name: LONG_NAME }, error: null });
    const calls = mockTables({ day_tasks: [{ data: { ...linkedDayTask, name: SHORT_NAME }, error: null }] });

    const result = await scheduleTask('task-1', { taskDate: '2026-11-18', type: 'yes_no' });

    expect(result.error).toBeNull();
    expect(result.data).toMatchObject({ id: 'day-1', name: SHORT_NAME });
    expect(SHORT_NAME.length).toBeLessThanOrEqual(80);
    expect(calls).toContainEqual({ table: 'day_tasks', method: 'update', args: [{ name: SHORT_NAME }] });
    expect(calls).toContainEqual({ table: 'day_tasks', method: 'eq', args: ['id', 'day-1'] });
    expect(from).not.toHaveBeenCalledWith('tasks');
  });

  it('does not touch the day copy when the name already fits', async () => {
    rpc.mockResolvedValue({ data: linkedDayTask, error: null });
    await scheduleTask('task-1', { taskDate: '2026-11-18', type: 'yes_no' });
    expect(from).not.toHaveBeenCalled();
  });

  it('returns RPC errors such as an already scheduled task', async () => {
    rpc.mockResolvedValue({ data: null, error: { message: 'Task already scheduled' } });
    const result = await scheduleTask('task-1', { taskDate: '2026-11-18', type: 'yes_no' });
    expect(result.error?.message).toBe('Task already scheduled');
    expect(result.data).toBeNull();
    expect(revalidatePath).not.toHaveBeenCalled();
  });
});

describe('rescheduleTask', () => {
  it('returns a clear error for an unlinked task and updates nothing', async () => {
    const calls = mockTables({ day_tasks: [{ data: null, error: null }] });
    const result = await rescheduleTask('task-1', '2026-11-20');
    expect(result.error?.message).toMatch(/not scheduled/i);
    expect(calls.some((call) => call.method === 'update')).toBe(false);
  });

  it('rejects an invalid date before any query', async () => {
    const result = await rescheduleTask('task-1', 'tomorrow');
    expect(result.error).toBeTruthy();
    expect(from).not.toHaveBeenCalled();
  });

  it('refuses to move a done task and updates nothing', async () => {
    const calls = mockTables({ day_tasks: [{ data: linkedDayTask, error: null }] });
    rpc.mockResolvedValue({ data: '2026-11-16T10:00:00Z', error: null });

    const result = await rescheduleTask('task-1', '2026-11-20');

    expect(rpc).toHaveBeenCalledWith('day_task_completed_at', { p_day_task_id: 'day-1' });
    expect(result.error?.message).toMatch(/un-tick it/i);
    expect(calls.some((call) => call.method === 'update')).toBe(false);
  });

  it("moves the linked day task's date through the day-task update path", async () => {
    rpc.mockResolvedValue({ data: null, error: null });
    const calls = mockTables({
      day_tasks: [
        { data: linkedDayTask, error: null },
        { data: linkedDayTask, error: null },
        { data: { ...linkedDayTask, task_date: '2026-11-20' }, error: null },
      ],
    });

    const result = await rescheduleTask('task-1', '2026-11-20');

    expect(result.error).toBeNull();
    expect(result.data).toMatchObject({ id: 'day-1', task_date: '2026-11-20' });
    expect(calls).toContainEqual({ table: 'day_tasks', method: 'eq', args: ['source_task_id', 'task-1'] });
    const update = calls.find((call) => call.method === 'update');
    expect(update?.args[0]).toMatchObject({ task_date: '2026-11-20', name: 'Write report' });
    expect(calls).toContainEqual({ table: 'day_tasks', method: 'eq', args: ['id', 'day-1'] });
    expect(from.mock.calls.every(([table]) => table === 'day_tasks')).toBe(true);
    expect(revalidatePath).toHaveBeenCalledWith('/tasks');
  });
});

describe('rescheduleTask with a long name', () => {
  it('moves a day task whose name is over 80 characters, shortening it', async () => {
    rpc.mockResolvedValue({ data: null, error: null });
    const long = { ...linkedDayTask, name: LONG_NAME };
    const calls = mockTables({
      day_tasks: [
        { data: long, error: null },
        { data: long, error: null },
        { data: { ...long, name: SHORT_NAME, task_date: '2026-11-20' }, error: null },
      ],
      tasks: [{ data: { name: LONG_NAME }, error: null }],
    });

    const result = await rescheduleTask('task-1', '2026-11-20');

    expect(result.error).toBeNull();
    const update = calls.find((call) => call.method === 'update');
    expect(update?.args[0]).toMatchObject({ task_date: '2026-11-20', name: SHORT_NAME });
    // The shortened day name never flows back into the full list name.
    expect(calls.some((call) => call.table === 'tasks' && call.method === 'update')).toBe(false);
  });
});

describe('updateTask rename sync', () => {
  const listTask = { id: 'task-1', name: LONG_NAME };

  it('renames the linked day task, shortened to fit, and refreshes the day views', async () => {
    const calls = mockTables({ tasks: [{ data: listTask, error: null }], day_tasks: [{ data: null, error: null }] });

    const result = await updateTask('task-1', { name: LONG_NAME });

    expect(result).toEqual({ data: listTask, error: null });
    const updates = calls.filter((call) => call.method === 'update');
    expect(updates).toEqual([
      { table: 'tasks', method: 'update', args: [{ name: LONG_NAME }] },
      { table: 'day_tasks', method: 'update', args: [{ name: SHORT_NAME }] },
    ]);
    expect(calls).toContainEqual({ table: 'day_tasks', method: 'eq', args: ['source_task_id', 'task-1'] });
    expect(calls).toContainEqual({ table: 'day_tasks', method: 'eq', args: ['user_id', 'user-1'] });
    expect(revalidatePath).toHaveBeenCalledWith('/');
    expect(revalidatePath).toHaveBeenCalledWith('/tasks');
  });

  it('leaves day tasks alone when the name is not changed', async () => {
    mockTables({ tasks: [{ data: { id: 'task-1' }, error: null }] });
    await updateTask('task-1', { note: 'hello' });
    expect(from).not.toHaveBeenCalledWith('day_tasks');
  });

  it('does not rename the day task when the list rename fails', async () => {
    mockTables({ tasks: [{ data: null, error: { message: 'nope' } }] });
    const result = await updateTask('task-1', { name: 'New name' });
    expect(result.error).toEqual({ message: 'nope' });
    expect(from).not.toHaveBeenCalledWith('day_tasks');
  });

  it('keeps the list rename but reports an error when the day task rename fails', async () => {
    mockTables({ tasks: [{ data: { id: 'task-1', name: 'New name' }, error: null }], day_tasks: [{ data: null, error: { message: 'offline' } }] });

    const result = await updateTask('task-1', { name: 'New name' });

    expect(result.data).toEqual({ id: 'task-1', name: 'New name' });
    expect(result.error?.message).toMatch(/its day/i);
    expect(revalidatePath).toHaveBeenCalledWith('/tasks');
  });
});

describe('unscheduleTask', () => {
  it('returns a clear error for an unlinked task and deletes nothing', async () => {
    const calls = mockTables({ day_tasks: [{ data: null, error: null }] });
    const result = await unscheduleTask('task-1');
    expect(result.error?.message).toMatch(/not scheduled/i);
    expect(calls.some((call) => call.method === 'delete')).toBe(false);
  });

  it('deletes only the linked day task and keeps the list task', async () => {
    const calls = mockTables({ day_tasks: [{ data: linkedDayTask, error: null }, { data: null, error: null }] });

    const result = await unscheduleTask('task-1');

    expect(result.error).toBeNull();
    const deletes = calls.filter((call) => call.method === 'delete');
    expect(deletes).toHaveLength(1);
    expect(deletes[0].table).toBe('day_tasks');
    expect(calls).toContainEqual({ table: 'day_tasks', method: 'eq', args: ['id', 'day-1'] });
    expect(from).not.toHaveBeenCalledWith('tasks');
    expect(revalidatePath).toHaveBeenCalledWith('/tasks');
    expect(revalidatePath).toHaveBeenCalledWith('/');
  });
});

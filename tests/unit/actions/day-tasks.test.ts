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

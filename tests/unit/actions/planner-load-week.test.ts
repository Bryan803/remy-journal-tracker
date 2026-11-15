import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadPlannerWeek } from '@/actions/planner';

/**
 * loadPlannerWeek wiring: the one-week block-exception display read stays unpaged, the lateness exception read is a
 * separate paged lookback read, day_task_states is paged and bounded through max(today, selected), and the habit
 * Late badges are built from those reads.
 */

type Row = Record<string, unknown>;
interface Call { table: string; ops: string[]; range: [number, number] | null }

let tableRows: Record<string, Row[]> = {};
let calls: Call[] = [];
let failTable: string | null = null;

const rowsFor = (table: string) => tableRows[table] ?? [];

/** Chainable, awaitable stand-in for the Supabase query builder that records every filter and honours .range(). */
function createBuilder(table: string) {
  const call: Call = { table, ops: [], range: null };
  calls.push(call);
  const record = (name: string) => (...args: unknown[]) => { call.ops.push(`${name}:${args.join(',')}`); return builder; };
  const resolve = () => {
    if (failTable === table) return { data: null, error: { message: `${table} failed` } };
    const rows = rowsFor(table);
    return { data: call.range ? rows.slice(call.range[0], call.range[1] + 1) : rows, error: null };
  };
  const builder: Record<string, unknown> = {
    range: (from: number, to: number) => { call.range = [from, to]; return builder; },
    maybeSingle: async () => ({ data: rowsFor(table)[0] ?? null, error: null }),
    then: (onFulfilled: (value: unknown) => unknown, onRejected?: (reason: unknown) => unknown) => Promise.resolve(resolve()).then(onFulfilled, onRejected),
  };
  for (const name of ['select', 'eq', 'lte', 'gte', 'lt', 'gt', 'or', 'order']) builder[name] = record(name);
  return builder;
}

vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    auth: { getClaims: async () => ({ data: { claims: { sub: 'user-1' } }, error: null }) },
    from: (table: string) => createBuilder(table),
  }),
}));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('@/lib/privacy', () => ({ isPrivacyUnlocked: async () => true }));

// Today is Wed 2026-08-26 (UTC). Weeks below are Monday-based.
const TODAY = '2026-08-26';
const WEEK_START = '2026-08-24';
const WEEK_END = '2026-08-30';

const callsTo = (table: string) => calls.filter((call) => call.table === table);
const pagedCalls = (table: string) => callsTo(table).filter((call) => call.range);

const habit = (over: Row = {}) => ({
  id: 'h1', user_id: 'user-1', category_id: null, name: 'Stretch', description: null, type: 'yes_no',
  target_value: null, target_unit: null, schedule_type: 'daily', schedule_config: {}, is_active: true,
  created_at: '2026-08-01T00:00:00.000Z', updated_at: '2026-08-01T00:00:00.000Z', ...over,
});
const block = (over: Row = {}) => ({
  id: 'b1', user_id: 'user-1', source_type: 'habit', task_id: null, habit_id: 'h1', start_date: '2026-08-10',
  start_time: '08:00', duration_minutes: 30, reminder_offsets: [], quota_weekdays: [], is_enabled: true,
  created_at: '2026-08-01T00:00:00.000Z', updated_at: '2026-08-01T00:00:00.000Z', ...over,
});
const blockException = (over: Row = {}) => ({
  id: 'e1', user_id: 'user-1', block_id: 'b1', original_date: '2026-08-10', is_skipped: true, moved_date: null,
  start_time: null, duration_minutes: null, created_at: '2026-08-01T00:00:00.000Z', updated_at: '2026-08-01T00:00:00.000Z', ...over,
});
const task = (over: Row = {}) => ({
  id: 't1', user_id: 'user-1', name: 'Write', task_date: '2026-08-20', type: 'yes_no', target_value: null, target_unit: null,
  current_value: null, completed_time: null, submitted_at: null, completed_at: null,
  created_at: '2026-08-20T00:00:00.000Z', updated_at: '2026-08-20T00:00:00.000Z', ...over,
});
const taskState = (index: number, over: Row = {}) => ({
  id: `s${String(index).padStart(5, '0')}`, task_id: 't1', user_id: 'user-1', state_date: '2026-08-20', current_value: null,
  completed_time: null, submitted_at: null, completed_at: null, note: null,
  created_at: '2026-08-20T00:00:00.000Z', updated_at: '2026-08-20T00:00:00.000Z', ...over,
});

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-08-26T12:00:00.000Z'));
  calls = [];
  failTable = null;
  tableRows = { profiles: [{ timezone: 'UTC' }] };
});
afterEach(() => vi.useRealTimers());

describe('loadPlannerWeek input guards', () => {
  it('rejects a selected date outside the requested week before reading anything', async () => {
    await expect(loadPlannerWeek(WEEK_START, '2026-08-31')).rejects.toThrow(/inside the requested week/);
    await expect(loadPlannerWeek(WEEK_START, '2026-08-23')).rejects.toThrow(/inside the requested week/);
    expect(calls).toHaveLength(0);
  });

  it('rejects malformed date keys', async () => {
    await expect(loadPlannerWeek('2026-8-24', TODAY)).rejects.toThrow();
    expect(calls).toHaveLength(0);
  });
});

describe('loadPlannerWeek block-exception reads (M1)', () => {
  it('keeps the display read to the requested week, unpaged, and pages a separate lateness read', async () => {
    await loadPlannerWeek(WEEK_START, TODAY);
    const exceptionCalls = callsTo('planner_block_exceptions');
    expect(exceptionCalls).toHaveLength(2);

    const display = exceptionCalls.find((call) => !call.range)!;
    expect(display.ops).toEqual([
      'select:*', 'eq:user_id,user-1',
      `or:and(original_date.gte.${WEEK_START},original_date.lte.${WEEK_END}),and(moved_date.gte.${WEEK_START},moved_date.lte.${WEEK_END})`,
    ]);

    // 60 days before 2026-08-26 is Sat 2026-06-27; its Monday is 2026-06-22. The read ends at today, not the week end.
    const late = exceptionCalls.find((call) => call.range)!;
    expect(late.range).toEqual([0, 999]);
    expect(late.ops).toEqual([
      'select:*', 'eq:user_id,user-1',
      `or:and(original_date.gte.2026-06-22,original_date.lte.${TODAY}),and(moved_date.gte.2026-06-22,moved_date.lte.${TODAY})`,
      'order:original_date', 'order:id',
    ]);
  });

  it('bounds the lateness read at today even when the viewed week is in the past', async () => {
    await loadPlannerWeek('2026-08-10', '2026-08-12');
    const late = pagedCalls('planner_block_exceptions')[0];
    expect(late.ops.join(' ')).toContain(`original_date.lte.${TODAY}`);
    const display = callsTo('planner_block_exceptions').find((call) => !call.range)!;
    expect(display.ops).toContain('or:and(original_date.gte.2026-08-10,original_date.lte.2026-08-16),and(moved_date.gte.2026-08-10,moved_date.lte.2026-08-16)');
  });

  it('pages the lateness read past 1000 rows while the display read stays a single unpaged call', async () => {
    tableRows.habits = [habit()];
    tableRows.planner_blocks = [block()];
    // Rows are served to both reads by the fake; the display result is filtered to blocks in the week, the late read is not.
    tableRows.planner_block_exceptions = Array.from({ length: 1200 }, (_, index) => blockException({ id: `e${index}`, original_date: '2026-08-10' }));
    const result = await loadPlannerWeek(WEEK_START, TODAY);
    expect(pagedCalls('planner_block_exceptions').map((call) => call.range)).toEqual([[0, 999], [1000, 1999]]);
    // The display read is a single unpaged call and returns what it was served for this week's blocks.
    expect(callsTo('planner_block_exceptions').filter((call) => !call.range)).toHaveLength(1);
    expect(result.blockExceptions).toHaveLength(1200);
  });

  it('ignores lateness exceptions of blocks that are not started/visible', async () => {
    tableRows.habits = [habit()];
    tableRows.planner_blocks = [block()];
    tableRows.planner_block_exceptions = [blockException({ id: 'orphan', block_id: 'gone' })];
    const result = await loadPlannerWeek(WEEK_START, TODAY);
    expect(result.blockExceptions).toEqual([]);
    // The orphan exception is dropped from lateness too, so b1 is judged on its own schedule.
    expect(result.habitBlockLateness).toEqual({ b1: { runStart: '2026-08-10', lateSince: '2026-08-10' } });
  });

  it('surfaces a display-read error', async () => {
    failTable = 'planner_block_exceptions';
    await expect(loadPlannerWeek(WEEK_START, TODAY)).rejects.toThrow(/planner_block_exceptions failed/);
  });
});

describe('loadPlannerWeek day_task_states read (M2)', () => {
  it('reads states through today for the user, ordered by unique keys, when the selected day is earlier', async () => {
    await loadPlannerWeek(WEEK_START, WEEK_START);
    const [states] = pagedCalls('day_task_states');
    expect(states.range).toEqual([0, 999]);
    expect(states.ops).toEqual(['select:*', 'eq:user_id,user-1', `lte:state_date,${TODAY}`, 'order:state_date', 'order:id']);
  });

  it('reads states through the selected day when it is after today', async () => {
    await loadPlannerWeek(WEEK_START, WEEK_END);
    expect(pagedCalls('day_task_states')[0].ops).toContain(`lte:state_date,${WEEK_END}`);
  });

  it('pages past 1000 rows so the newest state is not dropped', async () => {
    tableRows.day_tasks = [task()];
    // 1000 old not-done states, then the newest (done) state on page two.
    tableRows.day_task_states = [
      ...Array.from({ length: 1000 }, (_, index) => taskState(index)),
      taskState(1000, { state_date: '2026-08-25', completed_at: '2026-08-25T09:00:00.000Z', submitted_at: '2026-08-25T09:00:00.000Z' }),
    ];
    const result = await loadPlannerWeek(WEEK_START, TODAY);
    expect(pagedCalls('day_task_states').map((call) => call.range)).toEqual([[0, 999], [1000, 1999]]);
    // The newest state (page two) marks the task done as of the selected day, so it is not an open task.
    expect(result.openTasks).toEqual([]);
  });

  it('uses today (not the selected day) to decide which task states count as completed block tasks', async () => {
    tableRows.day_tasks = [task()];
    tableRows.planner_blocks = [block({ id: 'tb', source_type: 'task', task_id: 't1', habit_id: null })];
    tableRows.day_task_states = [taskState(1, { state_date: '2026-08-25', completed_at: '2026-08-25T09:00:00.000Z', submitted_at: '2026-08-25T09:00:00.000Z' })];
    const result = await loadPlannerWeek(WEEK_START, WEEK_START);
    // Viewing Monday 08-24: the task is still open there, yet it is complete as of today.
    expect(result.openTasks.map((item) => item.id)).toEqual(['t1']);
    expect(result.completedBlockTaskIds).toEqual(['t1']);
  });

  it('surfaces a states-read error', async () => {
    failTable = 'day_task_states';
    await expect(loadPlannerWeek(WEEK_START, TODAY)).rejects.toThrow(/day_task_states failed/);
  });
});

describe('loadPlannerWeek late badge data', () => {
  it('flags an undone habit block as late since its first undone day', async () => {
    tableRows.habits = [habit()];
    tableRows.planner_blocks = [block()];
    const result = await loadPlannerWeek(WEEK_START, TODAY);
    expect(result.habitBlockLateness).toEqual({ b1: { runStart: '2026-08-10', lateSince: '2026-08-10' } });
  });

  it('uses skip exceptions from the lateness read that fall outside the viewed week', async () => {
    tableRows.habits = [habit()];
    tableRows.planner_blocks = [block()];
    // 08-10 and 08-11 are outside the viewed week (08-24..08-30); only the lateness read can see them.
    tableRows.planner_block_exceptions = [
      blockException({ id: 'e1', original_date: '2026-08-10' }),
      blockException({ id: 'e2', original_date: '2026-08-11' }),
    ];
    const result = await loadPlannerWeek(WEEK_START, TODAY);
    expect(result.habitBlockLateness).toEqual({ b1: { runStart: '2026-08-12', lateSince: '2026-08-12' } });
  });

  it('is not late once the habit is completed through today', async () => {
    tableRows.habits = [habit()];
    tableRows.planner_blocks = [block({ start_date: '2026-08-24' })];
    tableRows.habit_completions = [
      { id: 'c1', habit_id: 'h1', completed_date: '2026-08-24', completed: true, value: null },
      { id: 'c2', habit_id: 'h1', completed_date: '2026-08-25', completed: true, value: null },
      { id: 'c3', habit_id: 'h1', completed_date: TODAY, completed: true, value: null },
    ];
    const result = await loadPlannerWeek(WEEK_START, TODAY);
    expect(result.habitBlockLateness).toEqual({});
  });

  it('reads habit completions for the lookback window only through today', async () => {
    tableRows.habits = [habit()];
    tableRows.planner_blocks = [block()];
    await loadPlannerWeek(WEEK_START, TODAY);
    const [history] = pagedCalls('habit_completions');
    expect(history.ops).toEqual(expect.arrayContaining(['gte:completed_date,2026-06-22', `lte:completed_date,${TODAY}`, 'eq:habits.user_id,user-1']));
  });

  it('ignores blocks that start after today', async () => {
    tableRows.habits = [habit()];
    tableRows.planner_blocks = [block({ id: 'future', start_date: '2026-08-28' })];
    const result = await loadPlannerWeek(WEEK_START, TODAY);
    expect(result.habitBlockLateness).toEqual({});
  });

  it('skips break days when counting lateness', async () => {
    tableRows.habits = [habit()];
    tableRows.planner_blocks = [block({ start_date: '2026-08-20' })];
    tableRows.user_breaks = [{ id: 'br1', user_id: 'user-1', start_date: '2026-08-20', end_date: '2026-08-23' }];
    const result = await loadPlannerWeek(WEEK_START, TODAY);
    expect(result.habitBlockLateness).toEqual({ b1: { runStart: '2026-08-24', lateSince: '2026-08-24' } });
    // breakDays covers the lookback range (not just the viewed week) so the same set drives the badges.
    expect(result.breakDays).toEqual(['2026-08-20', '2026-08-21', '2026-08-22', '2026-08-23']);
  });

  it('returns no habit badges when the completion history read fails', async () => {
    tableRows.habits = [habit()];
    tableRows.planner_blocks = [block()];
    failTable = 'habit_completions';
    const result = await loadPlannerWeek(WEEK_START, TODAY);
    expect(result.habitBlockLateness).toBeUndefined();
  });
});

describe('loadPlannerWeek result shape', () => {
  it('echoes the week window, timezone and privacy notice', async () => {
    const result = await loadPlannerWeek(WEEK_START, TODAY);
    expect(result).toMatchObject({ startDateKey: WEEK_START, endDateKey: WEEK_END, selectedDateKey: TODAY, timeZone: 'UTC', privateLogNotice: false });
  });
});

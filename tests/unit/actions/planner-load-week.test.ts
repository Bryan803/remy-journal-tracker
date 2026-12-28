import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadPlannerWeek } from '@/actions/planner';

/**
 * loadPlannerWeek wiring: the one-week block-exception display read stays unpaged, the lateness exception read is a
 * separate paged lookback read, day_task_states is paged and bounded through max(today, selected), and the habit
 * Late badges are built from those reads.
 */

type Row = Record<string, unknown>;
interface Call { table: string; ops: string[]; range: [number, number] | null; ids: string[] | null }

let tableRows: Record<string, Row[]> = {};
let calls: Call[] = [];
let failTable: string | null = null;
const privacy = vi.hoisted(() => ({ unlocked: true }));

const rowsFor = (table: string) => tableRows[table] ?? [];

/** Chainable, awaitable stand-in for the Supabase query builder that records every filter and honours .range(). */
function createBuilder(table: string) {
  const call: Call = { table, ops: [], range: null, ids: null };
  calls.push(call);
  const record = (name: string) => (...args: unknown[]) => { call.ops.push(`${name}:${args.join(',')}`); return builder; };
  const resolve = () => {
    if (failTable === table) return { data: null, error: { message: `${table} failed` } };
    if (call.ids) return { data: rowsFor(table).filter((row) => call.ids!.includes(row.id as string)), error: null };
    // Like PostgREST, start_date bounds apply.
    const latest = call.ops.find((op) => op.startsWith('lte:start_date,'))?.split(',')[1];
    const rows = rowsFor(table).filter((row) => !latest || !row.start_date || (row.start_date as string) <= latest);
    return { data: call.range ? rows.slice(call.range[0], call.range[1] + 1) : rows, error: null };
  };
  const builder: Record<string, unknown> = {
    range: (from: number, to: number) => { call.range = [from, to]; return builder; },
    in: (_column: string, ids: string[]) => { call.ids = ids; return builder; },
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
vi.mock('@/lib/privacy', () => ({ isPrivacyUnlocked: async () => privacy.unlocked }));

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
  privacy.unlocked = true;
  tableRows = { profiles: [{ timezone: 'UTC' }] };
});
afterEach(() => vi.useRealTimers());

describe('loadPlannerWeek habit tray modes', () => {
  it('loads due habits first and retains planned and off-day habits', async () => {
    tableRows.habits = [habit({ id: 'off', schedule_type: 'specific_days', schedule_config: { days: [1] } }), habit()];
    tableRows.planner_blocks = [block()];
    const result = await loadPlannerWeek(WEEK_START, TODAY);
    expect(result.dueHabits.map((row) => [row.id, row.isDue, row.isPlannedOnDate])).toEqual([['h1', true, true], ['off', false, false]]);
  });

  it('passes breaks to occurrence expansion and keeps the break habit in the tray', async () => {
    tableRows.habits = [habit()];
    tableRows.planner_blocks = [block()];
    tableRows.user_breaks = [{ id: 'br', user_id: 'user-1', start_date: TODAY, end_date: TODAY }];
    const result = await loadPlannerWeek(WEEK_START, TODAY);
    expect(result.occurrences.find((item) => item.dateKey === TODAY)).toMatchObject({ kind: 'habit', isBreakDay: true, hasConflict: false });
    expect(result.dueHabits).toEqual([expect.objectContaining({ id: 'h1', isDue: false, isPlannedOnDate: true })]);
  });

  it('does not let a one-off select the weekdays or reserve the week of a weekly habit', async () => {
    tableRows.habits = [habit({ schedule_type: 'times_per_week', schedule_config: { times: 2 } })];
    tableRows.planner_blocks = [block({ is_one_off: true, start_date: '2026-08-25', quota_weekdays: [2] })];
    const result = await loadPlannerWeek(WEEK_START, TODAY);
    expect(result.dueHabits).toEqual([expect.objectContaining({ id: 'h1', isDue: true, isPlanned: false, isPlannedThisWeek: false })]);
    expect(result.occurrences.map((item) => item.dateKey)).toEqual(['2026-08-25']);
  });
});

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

it('loadPlannerWeek leaves archived habits and their blocks out', async () => {
  // The habits read asks for active ones only, so an archived habit's block finds no habit.
  tableRows.planner_blocks = [block()];
  const result = await loadPlannerWeek(WEEK_START, TODAY);
  expect(callsTo('habits')[0].ops).toContain('eq:is_active,true');
  expect([result.blocks, result.occurrences, result.dueHabits]).toEqual([[], [], []]);
});

describe('loadPlannerWeek block-exception reads (M1)', () => {
  it('keeps the display read to the requested week and the night before it, unpaged, and pages a separate lateness read', async () => {
    await loadPlannerWeek(WEEK_START, TODAY);
    const exceptionCalls = callsTo('planner_block_exceptions');
    expect(exceptionCalls).toHaveLength(2);

    const display = exceptionCalls.find((call) => !call.range)!;
    expect(display.ops).toEqual([
      'select:*', 'eq:user_id,user-1',
      `or:and(original_date.gte.2026-08-23,original_date.lte.${WEEK_END}),and(moved_date.gte.2026-08-23,moved_date.lte.${WEEK_END})`,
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
    expect(display.ops).toContain('or:and(original_date.gte.2026-08-09,original_date.lte.2026-08-16),and(moved_date.gte.2026-08-09,moved_date.lte.2026-08-16)');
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
    const history = pagedCalls('habit_completions').find((call) => call.ops.includes('lte:completed_date,2026-08-26'))!;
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

describe('loadPlannerWeek habit completions for planned habits', () => {
  const completion = (over: Row = {}) => ({
    id: 'c1', habit_id: 'h1', completed_date: '2026-08-25', completed: true, value: null, input_text: null, input_image_url: null,
    completed_time: null, tracker_response: null, created_at: '2026-08-25T09:00:00.000Z', ...over,
  });
  const weekReads = () => callsTo('habit_completions').filter((call) => call.ops.includes(`lte:completed_date,${WEEK_END}`));

  it('reads the week range once and keys rows by habit and date', async () => {
    tableRows.habits = [habit()];
    tableRows.planner_blocks = [block()];
    tableRows.habit_completions = [completion(), completion({ id: 'c2', completed_date: TODAY, completed: false })];
    const result = await loadPlannerWeek(WEEK_START, TODAY);
    expect(weekReads()).toHaveLength(1);
    expect(weekReads()[0].ops).toEqual(expect.arrayContaining([
      'eq:habits.user_id,user-1', 'gte:completed_date,2026-08-17', `lte:completed_date,${WEEK_END}`,
    ]));
    expect(Object.keys(result.habitCompletions ?? {}).sort()).toEqual([`h1:2026-08-25`, `h1:${TODAY}`]);
    expect(result.habitCompletions?.['h1:2026-08-25']).toMatchObject({ id: 'c1', habit_id: 'h1', completed_date: '2026-08-25', done: true });
    expect(result.habitCompletions?.[`h1:${TODAY}`]).toMatchObject({ id: 'c2', done: false });
    expect(result.habitCompletions?.['h1:2026-08-25']).not.toHaveProperty('habits');
  });

  it('marks a count habit done only once the logged value reaches the target, and keeps the value', async () => {
    tableRows.habits = [habit({ type: 'count', target_value: 8 })];
    tableRows.planner_blocks = [block()];
    tableRows.habit_completions = [
      completion({ id: 'partial', completed_date: '2026-08-24', value: 3 }),
      completion({ id: 'full', completed_date: '2026-08-25', value: 8 }),
    ];
    const result = await loadPlannerWeek(WEEK_START, TODAY);
    expect(result.habitCompletions?.['h1:2026-08-24']).toMatchObject({ value: 3, done: false });
    expect(result.habitCompletions?.['h1:2026-08-25']).toMatchObject({ value: 8, done: true });
  });

  it('pages the reminder completion history so a done entry beyond 1000 rows still hides its cue', async () => {
    tableRows.habits = [habit()];
    tableRows.planner_blocks = [block()];
    tableRows.habit_completions = [
      ...Array.from({ length: 1000 }, (_, index) => completion({ id: `old-${index}`, habit_id: `other-${index}` })),
      completion({ id: 'last' }),
    ];
    const result = await loadPlannerWeek(WEEK_START, TODAY);
    expect(result.habitCompletions?.['h1:2026-08-25']).toMatchObject({ id: 'last', done: true });
    expect(weekReads().map((call) => call.range)).toEqual([[0, 999], [1000, 1999]]);
  });

  it('drops rows outside the week and rows of habits without blocks this week', async () => {
    tableRows.habits = [habit(), habit({ id: 'h2', name: 'Read' })];
    tableRows.planner_blocks = [block()];
    tableRows.habit_completions = [
      completion({ id: 'before', completed_date: '2026-08-23' }),
      completion({ id: 'after', completed_date: '2026-08-31' }),
      completion({ id: 'unplanned', habit_id: 'h2' }),
      completion({ id: 'hidden', habit_id: 'private-habit' }),
    ];
    const result = await loadPlannerWeek(WEEK_START, TODAY);
    expect(result.habitCompletions).toEqual({});
  });

  it('filters private habits in the database when privacy is locked', async () => {
    privacy.unlocked = false;
    tableRows.habits = [habit()];
    tableRows.planner_blocks = [block()];
    await loadPlannerWeek(WEEK_START, TODAY);
    expect(weekReads()[0].ops).toEqual(expect.arrayContaining(['select:*, habits!inner(user_id, is_private)', 'eq:habits.is_private,false']));
  });

  it('does not filter private habits when privacy is unlocked', async () => {
    tableRows.habits = [habit()];
    tableRows.planner_blocks = [block()];
    await loadPlannerWeek(WEEK_START, TODAY);
    expect(weekReads()[0].ops).not.toContain('eq:habits.is_private,false');
  });

  it('leaves habit completions absent when the read fails', async () => {
    tableRows.habits = [habit()];
    tableRows.planner_blocks = [block()];
    failTable = 'habit_completions';
    const result = await loadPlannerWeek(WEEK_START, TODAY);
    expect(result.habitCompletions).toBeUndefined();
  });
});

describe('loadPlannerWeek block task status as of today', () => {
  const taskBlock = (over: Row = {}) => block({ id: 'tb', source_type: 'task', task_id: 't1', habit_id: null, ...over });
  const done = (date: string) => ({ state_date: date, completed_at: `${date}T09:00:00.000Z`, submitted_at: `${date}T09:00:00.000Z` });

  it('carries a completion on an earlier date forward to today', async () => {
    tableRows.day_tasks = [task()];
    tableRows.planner_blocks = [taskBlock()];
    tableRows.day_task_states = [taskState(1, done('2026-08-21'))];
    const result = await loadPlannerWeek(WEEK_START, WEEK_START);
    expect(result.blockTaskStatus?.t1).toMatchObject({ id: 't1', name: 'Write', type: 'yes_no', state_date: '2026-08-21', done: true });
    expect(result.completedBlockTaskIds).toEqual(['t1']);
  });

  it('is not done when today has an undone state after a done one', async () => {
    tableRows.day_tasks = [task()];
    tableRows.planner_blocks = [taskBlock()];
    tableRows.day_task_states = [taskState(1, done('2026-08-21')), taskState(2, { state_date: TODAY })];
    const result = await loadPlannerWeek(WEEK_START, WEEK_START);
    expect(result.blockTaskStatus?.t1).toMatchObject({ state_date: TODAY, done: false });
    expect(result.completedBlockTaskIds).toEqual([]);
  });

  it('shows a future-dated task completed today as done', async () => {
    // A tick ahead of the task's date moves the task to today; its block stays on the planned day.
    tableRows.day_tasks = [task({ task_date: TODAY })];
    tableRows.planner_blocks = [taskBlock({ start_date: '2026-08-29' })];
    tableRows.day_task_states = [taskState(1, done(TODAY))];
    const result = await loadPlannerWeek(WEEK_START, '2026-08-29');
    expect(result.blockTaskStatus?.t1).toMatchObject({ task_date: TODAY, done: true });
    expect(result.completedBlockTaskIds).toEqual(['t1']);
  });

  it('stays done when the old task date arrives after an early tick moved the task', async () => {
    // Ticked on Wed 08-26 for Sat 08-29: task_date moved to 08-26 and the blank 08-29 state was removed.
    vi.setSystemTime(new Date('2026-08-29T12:00:00.000Z'));
    tableRows.day_tasks = [task({ task_date: '2026-08-26', created_at: '2026-08-24T00:00:00.000Z' })];
    tableRows.planner_blocks = [taskBlock({ start_date: '2026-08-29' })];
    tableRows.day_task_states = [taskState(1, done('2026-08-26'))];
    const result = await loadPlannerWeek(WEEK_START, '2026-08-29');
    expect(result.blockTaskStatus?.t1).toMatchObject({ task_date: '2026-08-26', state_date: '2026-08-26', done: true });
    expect(result.completedBlockTaskIds).toEqual(['t1']);
  });

  it('exposes track and time values, and only for block tasks', async () => {
    tableRows.day_tasks = [
      task({ id: 'track', type: 'track', target_value: 5, target_unit: 'pages' }),
      task({ id: 'clock', type: 'time' }),
      task({ id: 'loose' }),
    ];
    tableRows.planner_blocks = [taskBlock({ id: 'b-track', task_id: 'track' }), taskBlock({ id: 'b-clock', task_id: 'clock' })];
    tableRows.day_task_states = [
      taskState(1, { task_id: 'track', state_date: '2026-08-25', current_value: 3 }),
      taskState(2, { task_id: 'clock', state_date: TODAY, completed_time: '07:30' }),
    ];
    const result = await loadPlannerWeek(WEEK_START, TODAY);
    expect(Object.keys(result.blockTaskStatus ?? {}).sort()).toEqual(['clock', 'track']);
    expect(result.blockTaskStatus?.track).toMatchObject({ type: 'track', target_value: 5, target_unit: 'pages', current_value: 3, done: false });
    expect(result.blockTaskStatus?.clock).toMatchObject({ type: 'time', completed_time: '07:30', done: true });
    expect(result.completedBlockTaskIds).toEqual(['clock']);
  });

  it('keeps completedBlockTaskIds equal to the done entries of the status map', async () => {
    tableRows.day_tasks = [task(), task({ id: 't2', name: 'Call' }), task({ id: 't3', name: 'Ship' })];
    tableRows.planner_blocks = [taskBlock(), taskBlock({ id: 'tb2', task_id: 't2' }), taskBlock({ id: 'tb3', task_id: 't3' })];
    tableRows.day_task_states = [taskState(1, done('2026-08-22')), taskState(2, { task_id: 't3', ...done('2026-08-25') })];
    const result = await loadPlannerWeek(WEEK_START, TODAY);
    const doneIds = Object.values(result.blockTaskStatus ?? {}).filter((status) => status.done).map((status) => status.id);
    expect([...(result.completedBlockTaskIds ?? [])].sort()).toEqual(doneIds.sort());
    expect(doneIds.sort()).toEqual(['t1', 't3']);
  });

  it('uses today in a past week: a state dated today marks the block task done', async () => {
    tableRows.day_tasks = [task({ task_date: '2026-08-18' })];
    tableRows.planner_blocks = [taskBlock({ start_date: '2026-08-18' })];
    tableRows.day_task_states = [taskState(1, done(TODAY))];
    const result = await loadPlannerWeek('2026-08-17', '2026-08-18');
    expect(result.blockTaskStatus?.t1).toMatchObject({ state_date: TODAY, done: true });
    expect(result.completedBlockTaskIds).toEqual(['t1']);
  });

  it('carries early partial track progress to the task\'s own date, which it keeps', async () => {
    // Logged 2 of 5 on Wed 08-26 for Sat 08-29: not complete, so no move; the blank 08-29 state was removed.
    vi.setSystemTime(new Date('2026-08-29T12:00:00.000Z'));
    tableRows.day_tasks = [task({ task_date: '2026-08-29', type: 'track', target_value: 5, target_unit: 'pages', created_at: '2026-08-24T00:00:00.000Z' })];
    tableRows.planner_blocks = [taskBlock({ start_date: '2026-08-29' })];
    tableRows.day_task_states = [taskState(1, { state_date: '2026-08-26', current_value: 2, submitted_at: '2026-08-26T09:00:00.000Z' })];
    const result = await loadPlannerWeek(WEEK_START, '2026-08-29');
    expect(result.blockTaskStatus?.t1).toMatchObject({ task_date: '2026-08-29', state_date: '2026-08-26', current_value: 2, done: false });
    expect(result.completedBlockTaskIds).toEqual([]);
  });

  // Saves no longer leave a blank later state behind an early tick (save_day_task_state removes it), but a later
  // state can still exist, e.g. rows written before that change, so status as of today must not read past today.
  it('uses today in a future week: a state dated today counts and a later undone state is ignored', async () => {
    tableRows.day_tasks = [task({ task_date: '2026-09-01' })];
    tableRows.planner_blocks = [taskBlock({ start_date: '2026-09-01' })];
    tableRows.day_task_states = [taskState(1, done(TODAY)), taskState(2, { state_date: '2026-09-01' })];
    const result = await loadPlannerWeek('2026-08-31', '2026-09-02');
    // The states read runs through the selected day, so the fake serves the post-today state too.
    expect(pagedCalls('day_task_states')[0].ops).toContain('lte:state_date,2026-09-02');
    expect(result.blockTaskStatus?.t1).toMatchObject({ state_date: TODAY, done: true });
    expect(result.completedBlockTaskIds).toEqual(['t1']);
  });
});

describe('loadPlannerWeek day_tasks read', () => {
  it('pages with a unique order key so tasks past 1000 rows reach the block status', async () => {
    tableRows.day_tasks = [
      ...Array.from({ length: 1000 }, (_, index) => task({ id: `old${index}`, task_date: '2026-01-01' })),
      task({ id: 'new', name: 'Plan launch', task_date: '2026-08-28' }),
    ];
    tableRows.planner_blocks = [block({ id: 'tb', source_type: 'task', task_id: 'new', habit_id: null, start_date: '2026-08-28' })];
    tableRows.day_task_states = [taskState(1, { task_id: 'new', state_date: TODAY, completed_at: `${TODAY}T09:00:00.000Z`, submitted_at: `${TODAY}T09:00:00.000Z` })];
    const result = await loadPlannerWeek(WEEK_START, TODAY);
    const reads = callsTo('day_tasks');
    expect(reads.map((call) => call.range)).toEqual([[0, 999], [1000, 1999]]);
    expect(reads[0].ops).toEqual(['select:*', 'eq:user_id,user-1', 'order:task_date', 'order:created_at', 'order:id']);
    expect(result.blockTaskStatus?.new).toMatchObject({ name: 'Plan launch', done: true });
    expect(result.completedBlockTaskIds).toEqual(['new']);
  });

  it('surfaces a day_tasks read error', async () => {
    failTable = 'day_tasks';
    await expect(loadPlannerWeek(WEEK_START, TODAY)).rejects.toThrow(/day_tasks failed/);
  });
});

describe('loadPlannerWeek items that start or were planned outside the week', () => {
  const calendar = (over: Row = {}) => ({ id: 'c1', user_id: 'user-1', name: 'Personal', color_token: 'sage', position: 0, is_default: true, is_visible: true, is_private: false, ...over });
  const event = (over: Row = {}) => ({
    id: 'ev1', user_id: 'user-1', calendar_id: 'c1', title: 'Review', is_all_day: false, start_date: '2026-08-31', start_time: '09:00',
    duration_minutes: 60, all_day_duration_days: 1, location: null, notes: null, recurrence: { frequency: 'WEEKLY' }, recurrence_until: null, reminder_offsets: [], ...over,
  });
  const eventMove = (over: Row = {}) => ({ id: 'm1', user_id: 'user-1', event_id: 'ev1', original_date: '2026-08-31', is_cancelled: false, override_data: { start_date: '2026-08-30' }, moved_date: '2026-08-30', ...over });
  const blockMove = (over: Row = {}) => blockException({ block_id: 'tb', original_date: '2026-09-10', is_skipped: false, moved_date: '2026-08-27', ...over });
  const taskBlock = (over: Row = {}) => block({ id: 'tb', source_type: 'task', task_id: 't1', habit_id: null, start_date: '2026-09-10', ...over });
  const shown = (result: Awaited<ReturnType<typeof loadPlannerWeek>>) => result.occurrences.map((item) => [item.sourceId, item.dateKey]);

  it('shows an occurrence moved to before its series starts, with its event', async () => {
    tableRows.planner_calendars = [calendar()];
    tableRows.planner_events = [event()];
    tableRows.planner_event_exceptions = [eventMove()];
    const result = await loadPlannerWeek(WEEK_START, TODAY);
    expect(shown(result)).toEqual([['ev1', '2026-08-30']]);
    expect(result.events.map((item) => item.id)).toEqual(['ev1']);
    expect(callsTo('planner_events').at(-1)).toMatchObject({ ids: ['ev1'], ops: ['select:*', 'eq:user_id,user-1'] });
  });

  it('keeps a moved occurrence of a private calendar hidden', async () => {
    privacy.unlocked = false;
    // The locked calendar read returns no private calendar.
    tableRows.planner_calendars = [];
    tableRows.planner_events = [event({ calendar_id: 'private' })];
    tableRows.planner_event_exceptions = [eventMove()];
    const result = await loadPlannerWeek(WEEK_START, TODAY);
    expect(result.occurrences).toEqual([]);
    expect(result.events).toEqual([]);
    expect(result.eventExceptions).toEqual([]);
  });

  it('shows a session moved to before its planned week, but not a disabled one', async () => {
    tableRows.day_tasks = [task()];
    tableRows.planner_blocks = [taskBlock(), taskBlock({ id: 'off', is_enabled: false })];
    tableRows.planner_block_exceptions = [blockMove(), blockMove({ id: 'e2', block_id: 'off' })];
    const result = await loadPlannerWeek(WEEK_START, TODAY);
    expect(shown(result)).toEqual([['tb', '2026-08-27']]);
    expect(result.blocks.map((item) => item.id)).toEqual(['tb']);
  });

  it('shows a session moved into a past week although its block starts after that week', async () => {
    tableRows.day_tasks = [task()];
    tableRows.planner_blocks = [taskBlock({ start_date: '2026-08-25' })];
    tableRows.planner_block_exceptions = [blockMove({ original_date: '2026-08-25', moved_date: '2026-08-12' })];
    expect(shown(await loadPlannerWeek('2026-08-10', '2026-08-12'))).toEqual([['tb', '2026-08-12']]);
  });

  it('keeps a weekly habit due when its block only reaches the week through a move', async () => {
    tableRows.habits = [habit({ schedule_type: 'times_per_week', schedule_config: { times: 1 } })];
    tableRows.planner_blocks = [block({ start_date: '2026-09-07', quota_weekdays: [1] })];
    tableRows.planner_block_exceptions = [blockException({ original_date: '2026-09-07', is_skipped: false, moved_date: '2026-08-28' })];
    const result = await loadPlannerWeek(WEEK_START, TODAY);
    expect(shown(result)).toEqual([['b1', '2026-08-28']]);
    expect(result.dueHabits.map((item) => item.id)).toEqual(['h1']);
  });

  it('shows the night session that runs into Monday, with its done state', async () => {
    tableRows.habits = [habit()];
    tableRows.planner_blocks = [block({ start_time: '23:30', duration_minutes: 60 })];
    tableRows.habit_completions = [{ id: 'c1', habit_id: 'h1', completed_date: '2026-08-23', completed: true, value: null }];
    const result = await loadPlannerWeek(WEEK_START, TODAY);
    expect(shown(result)[0]).toEqual(['b1', '2026-08-23']);
    expect(result.habitCompletions?.['h1:2026-08-23']).toMatchObject({ done: true });
  });

  it('keeps every block when more than one response holds them', async () => {
    tableRows.day_tasks = [task()];
    tableRows.planner_blocks = [
      ...Array.from({ length: 1000 }, (_, index) => taskBlock({ id: `old${index}`, start_date: '2025-01-01' })),
      taskBlock({ id: 'newest', start_date: TODAY }),
    ];
    const result = await loadPlannerWeek(WEEK_START, TODAY);
    expect(shown(result)).toEqual([['newest', TODAY]]);
    expect(pagedCalls('planner_blocks').map((call) => call.range)).toEqual([[0, 999], [1000, 1999]]);
    expect(pagedCalls('planner_blocks')[0].ops.slice(-2)).toEqual(['order:start_date', 'order:id']);
  });
});

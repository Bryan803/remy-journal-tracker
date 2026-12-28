import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { revalidatePath } from 'next/cache';
import { buildPlannerOccurrences } from '@/lib/planner/occurrences';
import { endDateForDuration } from '@/lib/planner/time';
import type { Habit } from '@/types/database';
import type { PlannerBlock, PlannerBlockException, PlannerOccurrence, PlannerOccurrenceKind, PlannerWeekData } from '@/types/planner';

const mocks = vi.hoisted(() => ({ claims: vi.fn(), load: vi.fn(), prefs: vi.fn(), from: vi.fn(), unlocked: vi.fn() }));
vi.mock('server-only', () => ({}));
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => ({ auth: { getClaims: mocks.claims }, from: mocks.from }) }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('@/lib/privacy', () => ({ isPrivacyUnlocked: mocks.unlocked }));
vi.mock('@/lib/auth/current', () => ({
  loadProfileForUser: async () => ({ data: { timezone: 'Asia/Jakarta' }, error: null }),
  loadPlannerPreferencesForUser: mocks.prefs,
}));
vi.mock('@/lib/planner/load-week', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/planner/load-week')>()),
  loadPlannerWeekForUser: mocks.load,
}));

import { autoResolvePlannerConflicts } from '@/actions/planner';

const MON = '2026-12-07';
const WED = '2026-12-09';
const FRI = '2026-12-11';
const SUN = '2026-12-13';
const NEXT_MON = '2026-12-14';
/** Wednesday 08:00 in Asia/Jakarta (UTC+7): Monday and Tuesday are past. */
const NOW = new Date('2026-12-09T01:00:00Z');

const habit = { id: 'habit', user_id: 'user', category_id: null, name: 'Stretch', description: null, type: 'yes_no', target_value: null, target_unit: null, schedule_type: 'daily', schedule_config: {}, is_active: true, carry_over: false, created_at: '2026-11-01T00:00:00Z', updated_at: '' } satisfies Habit;

function block(id: string, startDate: string, startTime: string, durationMinutes: number, sourceType: 'task' | 'habit' = 'task'): PlannerBlock {
  return {
    id, user_id: 'verified-owner', source_type: sourceType, task_id: sourceType === 'task' ? `task-${id}` : null, habit_id: sourceType === 'habit' ? 'habit' : null,
    start_date: startDate, start_time: `${startTime}:00`, duration_minutes: durationMinutes, reminder_offsets: [], quota_weekdays: [], is_enabled: true, is_all_day: false, is_one_off: false, created_at: '', updated_at: '',
  };
}

function event(key: string, dateKey: string, startTime: string, durationMinutes: number, kind: PlannerOccurrenceKind = 'event'): PlannerOccurrence {
  return {
    id: key, occurrenceKey: `${kind}:${key}`, kind, sourceId: key, title: key, dateKey, endDateKey: endDateForDuration(dateKey, startTime, durationMinutes),
    isAllDay: false, startTime, durationMinutes, colorToken: 'sage', calendarId: null, reminderOffsets: [],
  };
}

function exception(blockId: string, originalDate: string, overrides: Partial<PlannerBlockException> = {}): PlannerBlockException {
  return {
    id: `x-${blockId}-${originalDate}`, user_id: 'verified-owner', block_id: blockId, original_date: originalDate, is_skipped: false,
    moved_date: null, start_time: null, duration_minutes: null, keep_in_place: false, created_at: '', updated_at: '', ...overrides,
  };
}

type Filter = [string, string, unknown];
interface WriteCall { op: 'insert-if-absent' | 'update'; row: Record<string, unknown>; filters: Filter[]; options?: unknown; applied: boolean }

/** A tiny planner_block_exceptions table with the same compare-and-set semantics as Postgres via PostgREST. */
const db = {
  blocks: [] as PlannerBlock[],
  exceptions: [] as PlannerBlockException[],
  events: [] as PlannerOccurrence[],
  writes: [] as WriteCall[],
  /** When set, the next load returns this stale snapshot instead of the table (a second tab that read earlier). */
  staleSnapshot: null as PlannerBlockException[] | null,
  /** Extra week fields (done state) merged into every week load. */
  weekExtras: {} as Partial<PlannerWeekData>,
  /** Occurrences returned for a load of the following week (starting NEXT_MON). */
  nextWeek: [] as PlannerOccurrence[],
};

function weekFrom(exceptions: PlannerBlockException[]): PlannerWeekData {
  const occurrences = buildPlannerOccurrences({
    calendars: [], events: [], eventExceptions: [], blocks: db.blocks, blockExceptions: exceptions,
    tasks: [], habits: [habit], notes: [], rangeStart: MON, rangeEnd: SUN, timeZone: 'Asia/Jakarta',
  });
  return {
    startDateKey: MON, endDateKey: SUN, selectedDateKey: WED, blocks: db.blocks, blockExceptions: exceptions.map((row) => ({ ...row })),
    occurrences: [...occurrences, ...db.events], ...db.weekExtras,
  } as PlannerWeekData;
}

function exceptionsTable() {
  return {
    upsert: (row: Record<string, unknown>, options: { ignoreDuplicates?: boolean }) => ({
      select: async () => {
        const exists = db.exceptions.some((item) => item.block_id === row.block_id && item.original_date === row.original_date);
        const applied = !exists;
        db.writes.push({ op: 'insert-if-absent', row, filters: [], options, applied });
        if (!options.ignoreDuplicates) throw new Error('auto-resolve must never overwrite an existing exception');
        if (applied) db.exceptions.push(exception(row.block_id as string, row.original_date as string, { ...row, id: `new-${db.exceptions.length}` } as Partial<PlannerBlockException>));
        return { data: applied ? [{ id: 'new' }] : [], error: null };
      },
    }),
    update: (row: Record<string, unknown>) => {
      const filters: Filter[] = [];
      const builder = {
        eq: (column: string, value: unknown) => { filters.push(['eq', column, value]); return builder; },
        is: (column: string, value: unknown) => { filters.push(['is', column, value]); return builder; },
        select: async () => {
          const target = db.exceptions.find((item) => filters.every(([, column, value]) => item[column as keyof PlannerBlockException] === value));
          db.writes.push({ op: 'update', row, filters, applied: Boolean(target) });
          if (target) Object.assign(target, row);
          return { data: target ? [{ id: target.id }] : [], error: null };
        },
      };
      return builder;
    },
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  Object.assign(db, { blocks: [], exceptions: [], events: [], writes: [], staleSnapshot: null, weekExtras: {}, nextWeek: [] });
  mocks.unlocked.mockResolvedValue(true);
  mocks.claims.mockResolvedValue({ data: { claims: { sub: 'verified-owner' } }, error: null });
  mocks.prefs.mockResolvedValue({ data: { workStart: '07:00', workEnd: '22:00', autoResolve: true }, error: null });
  mocks.load.mockImplementation(async (_context: unknown, weekStart: string) => {
    if (weekStart === NEXT_MON) return { startDateKey: NEXT_MON, endDateKey: '2026-12-20', blocks: [], blockExceptions: [], occurrences: db.nextWeek } as unknown as PlannerWeekData;
    const snapshot = db.staleSnapshot ?? db.exceptions;
    db.staleSnapshot = null;
    return weekFrom(snapshot);
  });
  mocks.from.mockImplementation((table: string) => {
    if (table === 'planner_blocks') return {
      update: (values: Record<string, unknown>) => {
        const filters: Filter[] = [];
        const builder = {
          eq: (column: string, value: unknown) => { filters.push(['eq', column, value]); return builder; },
          select: async () => {
            const target = db.blocks.find((item) => filters.every(([, column, value]) => item[column as keyof PlannerBlock] === value));
            if (target) Object.assign(target, values);
            return { data: target ? [{ id: target.id }] : [], error: null };
          },
        };
        return builder;
      },
    };
    if (table !== 'planner_block_exceptions') throw new Error(`unexpected table ${table}`);
    return exceptionsTable();
  });
});

afterEach(() => vi.useRealTimers());

describe('autoResolvePlannerConflicts', () => {
  it('keeps a one-off habit pinned by its current start date', async () => {
    db.blocks = [{ ...block('once', WED, '10:00', 30, 'habit'), is_one_off: true }];
    db.exceptions = [exception('once', WED, { keep_in_place: true })];
    db.events = [event('Standup', WED, '10:00', 30)];
    const result = await autoResolvePlannerConflicts(MON, WED);
    expect(result.error).toBeNull();
    expect(result.data?.moved).toEqual([]);
    expect(db.blocks[0].start_time).toBe('10:00:00');
    expect(db.writes).toEqual([]);
  });
  it('moves one-off habits directly and returns their previous placement for Undo', async () => {
    db.blocks = [{ ...block('once', WED, '10:00', 30, 'habit'), is_one_off: true }];
    db.events = [event('Standup', WED, '10:00', 30)];
    const result = await autoResolvePlannerConflicts(MON, WED);
    expect(result.error).toBeNull();
    expect(result.data?.moved).toEqual([expect.objectContaining({ blockId: 'once', previous: { isSkipped: false, movedDate: WED, startTime: '10:00', durationMinutes: 30 } })]);
    expect(db.blocks[0].start_time).toBe('08:00');
    expect(db.exceptions).toEqual([]);
  });
  it('does nothing when the setting is off', async () => {
    mocks.prefs.mockResolvedValue({ data: { workStart: '07:00', workEnd: '22:00', autoResolve: false }, error: null });
    db.blocks = [block('b1', WED, '10:00', 30)];
    db.events = [event('Standup', WED, '10:00', 30)];
    expect(await autoResolvePlannerConflicts(MON, WED)).toEqual({ data: { moved: [], couldNotMove: [] }, error: null });
    expect(mocks.load).not.toHaveBeenCalled();
    expect(mocks.from).not.toHaveBeenCalled();
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it('rejects a bad week and an unauthenticated caller without loading', async () => {
    expect((await autoResolvePlannerConflicts(MON, '2026-12-20')).error).toBeTruthy();
    mocks.claims.mockResolvedValue({ data: null, error: new Error('expired') });
    expect((await autoResolvePlannerConflicts(MON, WED)).error).toMatch(/Unauthorized/);
    expect(mocks.load).not.toHaveBeenCalled();
  });

  it('loads the week for the verified owner in the profile time zone', async () => {
    await autoResolvePlannerConflicts(MON, WED);
    expect(mocks.load).toHaveBeenCalledWith(expect.objectContaining({ userId: 'verified-owner', timeZone: 'Asia/Jakarta' }), MON, WED);
  });

  it('moves only future task/habit occurrences that clash with an event, inserting a new exception if absent', async () => {
    db.blocks = [
      block('past', MON, '10:00', 30), block('started', WED, '07:30', 60), block('today', WED, '10:00', 30),
      block('friday', FRI, '09:00', 60, 'habit'), block('task-a', FRI, '15:00', 60), block('task-b', FRI, '15:30', 60),
    ];
    db.events = [
      event('Past meeting', MON, '10:00', 60), event('Breakfast', WED, '07:00', 120), event('Standup', WED, '10:00', 30),
      event('Remote sync', FRI, '08:30', 60, 'external'),
    ];
    const result = await autoResolvePlannerConflicts(MON, WED);
    expect(result.error).toBeNull();
    expect(result.data?.couldNotMove).toEqual([]);
    expect(result.data?.moved).toEqual([
      { blockId: 'today', originalDate: WED, occurrenceKey: `task:today:${WED}`, title: 'Task session', kind: 'task', from: { dateKey: WED, startTime: '10:00' }, to: { dateKey: WED, startTime: '09:00' }, because: ['Standup'], previous: null },
      { blockId: 'friday', originalDate: FRI, occurrenceKey: `habit:friday:${FRI}`, title: 'Stretch', kind: 'habit', from: { dateKey: FRI, startTime: '09:00' }, to: { dateKey: FRI, startTime: '07:00' }, because: ['Remote sync'], previous: null },
    ]);
    expect(db.writes.map((write) => [write.op, write.row, write.options])).toEqual([
      ['insert-if-absent', { user_id: 'verified-owner', block_id: 'today', original_date: WED, is_skipped: false, moved_date: null, start_time: '09:00', duration_minutes: null, keep_in_place: false }, { onConflict: 'block_id,original_date', ignoreDuplicates: true }],
      ['insert-if-absent', { user_id: 'verified-owner', block_id: 'friday', original_date: FRI, is_skipped: false, moved_date: null, start_time: '07:00', duration_minutes: null, keep_in_place: false }, { onConflict: 'block_id,original_date', ignoreDuplicates: true }],
    ]);
    expect(revalidatePath).toHaveBeenCalledWith('/planner');
  });

  it('counts blocks already moved as busy, in start order', async () => {
    db.blocks = [block('second', FRI, '10:30', 60), block('first', FRI, '10:00', 60)];
    db.events = [event('Workshop', FRI, '10:00', 120)];
    const result = await autoResolvePlannerConflicts(MON, WED);
    expect(result.data?.moved.map((move) => [move.blockId, move.to.startTime])).toEqual([['first', '07:00'], ['second', '08:00']]);
  });

  it('updates an existing exception only while it still matches what was read, and returns it for Undo', async () => {
    db.blocks = [block('b1', '2026-12-10', '09:00', 60)];
    db.exceptions = [exception('b1', '2026-12-10', { moved_date: FRI, start_time: '13:00:00', duration_minutes: 45 })];
    db.events = [event('Lunch', FRI, '13:00', 60)];
    const result = await autoResolvePlannerConflicts(MON, WED);
    expect(result.data?.moved).toEqual([expect.objectContaining({
      blockId: 'b1', originalDate: '2026-12-10', from: { dateKey: FRI, startTime: '13:00' }, to: { dateKey: FRI, startTime: '07:00' },
      previous: { isSkipped: false, movedDate: FRI, startTime: '13:00:00', durationMinutes: 45, keepInPlace: false },
    })]);
    expect(db.writes).toEqual([expect.objectContaining({ op: 'update', row: { start_time: '07:00' }, applied: true })]);
    expect(db.writes[0].filters).toEqual(expect.arrayContaining([
      ['eq', 'id', 'x-b1-2026-12-10'], ['eq', 'user_id', 'verified-owner'], ['eq', 'is_skipped', false], ['eq', 'keep_in_place', false],
      ['eq', 'moved_date', FRI], ['eq', 'start_time', '13:00:00'], ['eq', 'duration_minutes', 45],
    ]));
    expect(db.exceptions[0]).toEqual(expect.objectContaining({ moved_date: FRI, start_time: '07:00', duration_minutes: 45 }));
  });

  it('matches null columns with IS NULL in the compare-and-set', async () => {
    db.blocks = [block('b1', FRI, '09:00', 60)];
    db.exceptions = [exception('b1', FRI, { duration_minutes: 30 })];
    db.events = [event('Call', FRI, '09:00', 30)];
    await autoResolvePlannerConflicts(MON, WED);
    expect(db.writes[0].filters).toEqual(expect.arrayContaining([['is', 'moved_date', null], ['is', 'start_time', null], ['eq', 'duration_minutes', 30]]));
  });

  it('skips pinned occurrences', async () => {
    db.blocks = [block('b1', FRI, '09:00', 60)];
    db.exceptions = [exception('b1', FRI, { keep_in_place: true })];
    db.events = [event('Call', FRI, '09:00', 30)];
    expect(await autoResolvePlannerConflicts(MON, WED)).toEqual({ data: { moved: [], couldNotMove: [] }, error: null });
    expect(db.writes).toEqual([]);
  });

  it('reports a block with no free time left that day and writes nothing', async () => {
    db.blocks = [block('b1', FRI, '12:00', 60)];
    db.events = [event('Offsite', FRI, '07:00', 900)];
    const result = await autoResolvePlannerConflicts(MON, WED);
    expect(result.data).toEqual({
      moved: [],
      couldNotMove: [{ blockId: 'b1', originalDate: FRI, occurrenceKey: `task:b1:${FRI}`, title: 'Task session', kind: 'task', at: { dateKey: FRI, startTime: '12:00' }, because: ['Offsite'] }],
    });
    expect(db.writes).toEqual([]);
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it('is idempotent: a second call in a row moves nothing and writes nothing', async () => {
    db.blocks = [block('b1', FRI, '09:00', 60), block('b2', FRI, '09:30', 30)];
    db.exceptions = [exception('b2', FRI, { duration_minutes: 30 })];
    db.events = [event('Call', FRI, '09:00', 60)];
    expect((await autoResolvePlannerConflicts(MON, WED)).data?.moved).toHaveLength(2);
    const before = db.exceptions.map((row) => ({ ...row }));
    db.writes = [];
    expect(await autoResolvePlannerConflicts(MON, WED)).toEqual({ data: { moved: [], couldNotMove: [] }, error: null });
    expect(db.writes).toEqual([]);
    expect(db.exceptions).toEqual(before);
  });

  it('does not report a move it lost to a concurrent caller (no exception before)', async () => {
    db.blocks = [block('b1', FRI, '09:00', 60)];
    db.events = [event('Call', FRI, '09:00', 60)];
    db.staleSnapshot = [];
    db.exceptions = [exception('b1', FRI, { start_time: '07:00' })];
    const result = await autoResolvePlannerConflicts(MON, WED);
    expect(result).toEqual({ data: { moved: [], couldNotMove: [], stoppedEarly: true }, error: null });
    expect(db.writes).toEqual([expect.objectContaining({ op: 'insert-if-absent', applied: false })]);
    expect(db.exceptions).toHaveLength(1);
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it('does not report a move it lost to a concurrent caller (existing exception changed)', async () => {
    db.blocks = [block('b1', FRI, '09:00', 60)];
    db.events = [event('Call', FRI, '09:00', 60)];
    const read = exception('b1', FRI, { duration_minutes: 60 });
    db.staleSnapshot = [read];
    db.exceptions = [{ ...read, start_time: '07:00' }];
    const result = await autoResolvePlannerConflicts(MON, WED);
    expect(result.data?.moved).toEqual([]);
    expect(result.data?.stoppedEarly).toBe(true);
    expect(db.writes).toEqual([expect.objectContaining({ op: 'update', applied: false })]);
    expect(db.exceptions[0].start_time).toBe('07:00');
  });

  it('stops the pass after a lost claim: later moves were planned on stale slots and are not attempted', async () => {
    const THU = '2026-12-10';
    const SAT = '2026-12-12';
    db.blocks = [block('thu', THU, '12:00', 60), block('b1', FRI, '09:00', 60), block('b2', FRI, '09:30', 30), block('sat', SAT, '12:00', 60)];
    db.events = [event('Offsite', THU, '07:00', 900), event('Call', FRI, '09:00', 90), event('Retreat', SAT, '07:00', 900)];
    // Another tab moved b1 after this pass read the week.
    db.staleSnapshot = [];
    db.exceptions = [exception('b1', FRI, { start_time: '07:00' })];
    const result = await autoResolvePlannerConflicts(MON, WED);
    expect(result.error).toBeNull();
    expect(result.data?.moved).toEqual([]);
    expect(result.data?.stoppedEarly).toBe(true);
    // Thursday was judged before the lost claim; Saturday comes after it and is not reported.
    expect(result.data?.couldNotMove.map((item) => item.blockId)).toEqual(['thu']);
    expect(db.writes).toEqual([expect.objectContaining({ op: 'insert-if-absent', applied: false, row: expect.objectContaining({ block_id: 'b1' }) })]);
    expect(db.exceptions).toHaveLength(1);
  });

  it('keeps moves made before a lost claim and reports them', async () => {
    db.blocks = [block('b1', FRI, '09:00', 60), block('b2', FRI, '09:30', 30)];
    db.events = [event('Call', FRI, '09:00', 90)];
    const read = exception('b2', FRI, { duration_minutes: 30 });
    db.staleSnapshot = [read];
    db.exceptions = [{ ...read, start_time: '12:00' }];
    const result = await autoResolvePlannerConflicts(MON, WED);
    expect(result.data?.moved.map((move) => [move.blockId, move.to.startTime])).toEqual([['b1', '07:00']]);
    expect(result.data?.stoppedEarly).toBe(true);
    expect(revalidatePath).toHaveBeenCalledWith('/planner');
  });

  it('does not move a done block, but keeps it busy', async () => {
    db.blocks = [block('done', FRI, '09:00', 60), block('open', FRI, '09:30', 30), block('done-early', FRI, '07:00', 30, 'habit')];
    db.events = [event('Call', FRI, '09:00', 60)];
    db.weekExtras = {
      blockTaskStatus: { 'task-done': { done: true } as NonNullable<PlannerWeekData['blockTaskStatus']>[string] },
      habitCompletions: { [`habit:${FRI}`]: { done: true } as NonNullable<PlannerWeekData['habitCompletions']>[string] },
    };
    const result = await autoResolvePlannerConflicts(MON, WED);
    expect(result.data?.moved.map((move) => [move.blockId, move.to.startTime])).toEqual([['open', '07:30']]);
    expect(db.writes.map((write) => write.row.block_id)).toEqual(['open']);
  });

  it('while privacy-locked, loads private events and treats them as busy without naming them', async () => {
    mocks.unlocked.mockResolvedValue(false);
    db.blocks = [block('b1', FRI, '10:00', 30), block('b2', FRI, '14:00', 30)];
    db.events = [
      { ...event('Therapy', FRI, '07:00', 120), isPrivate: true },
      event('Standup', FRI, '10:00', 30),
      { ...event('Doctor', FRI, '14:00', 60), isPrivate: true },
    ];
    const result = await autoResolvePlannerConflicts(MON, WED);
    expect(mocks.load).toHaveBeenCalledWith(expect.objectContaining({ includePrivate: true }), MON, WED);
    expect(result.data?.moved.map((move) => [move.blockId, move.to.startTime, move.because])).toEqual([
      ['b1', '09:00', ['Standup']],
      ['b2', '09:30', ['Busy']],
    ]);
    expect(JSON.stringify(result)).not.toMatch(/Therapy|Doctor/);
  });

  it('while privacy-locked, never moves a private block', async () => {
    mocks.unlocked.mockResolvedValue(false);
    db.blocks = [block('hidden', FRI, '10:00', 30, 'habit')];
    db.events = [event('Standup', FRI, '10:00', 30)];
    const privateHabitWeek = weekFrom([]);
    mocks.load.mockResolvedValueOnce({ ...privateHabitWeek, occurrences: privateHabitWeek.occurrences.map((item) => item.kind === 'habit' ? { ...item, isPrivate: true } : item) });
    expect(await autoResolvePlannerConflicts(MON, WED)).toEqual({ data: { moved: [], couldNotMove: [] }, error: null });
    expect(db.writes).toEqual([]);
  });

  it('checks a Sunday block that runs past midnight against the next Monday', async () => {
    db.blocks = [block('late', SUN, '21:45', 30), block('overnight', SUN, '23:30', 60)];
    db.nextWeek = [event('Early flight', NEXT_MON, '00:00', 90), event('Sunday party', SUN, '23:00', 120)];
    const result = await autoResolvePlannerConflicts(MON, WED);
    expect(mocks.load).toHaveBeenCalledWith(expect.objectContaining({ includePrivate: true }), NEXT_MON, NEXT_MON);
    expect(result.data?.moved.map((move) => [move.blockId, move.to, move.because])).toEqual([
      ['overnight', { dateKey: SUN, startTime: '07:00' }, ['Early flight']],
    ]);
  });

  it('loads only the requested week when nothing runs past Sunday midnight', async () => {
    db.blocks = [block('b1', SUN, '21:00', 60)];
    db.events = [event('Call', SUN, '21:00', 30)];
    await autoResolvePlannerConflicts(MON, WED);
    expect(mocks.load).toHaveBeenCalledTimes(1);
  });

  it('returns the moves already made when a later write fails', async () => {
    db.blocks = [block('b1', FRI, '09:00', 30), block('b2', FRI, '09:30', 30)];
    db.events = [event('Call', FRI, '09:00', 60)];
    let calls = 0;
    mocks.from.mockImplementation(() => {
      calls += 1;
      if (calls === 1) return exceptionsTable();
      return { upsert: () => ({ select: async () => ({ data: null, error: { message: 'boom' } }) }) };
    });
    const result = await autoResolvePlannerConflicts(MON, WED);
    expect(result.data?.moved.map((move) => move.blockId)).toEqual(['b1']);
    expect(result.error).toBe('boom');
    expect(revalidatePath).toHaveBeenCalledWith('/planner');
  });
});

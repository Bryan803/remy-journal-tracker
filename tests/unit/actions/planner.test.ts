import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createPlannerBlock, createPlannerEvent, restorePlannerBlockException, setPlannerBlockException } from '@/actions/planner';
import { endDateForDuration } from '@/lib/planner/time';
import type { PlannerBlock, PlannerOccurrence, PlannerOccurrenceKind } from '@/types/planner';

const from = vi.fn();
const loadWeek = vi.hoisted(() => vi.fn());
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => ({ auth: { getClaims: async () => ({ data: { claims: { sub: 'user-1' } }, error: null }) }, from }) }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('@/lib/privacy', () => ({ isPrivacyUnlocked: async () => false }));
vi.mock('@/lib/auth/current', () => ({ loadProfileForUser: async () => ({ data: { timezone: 'UTC' }, error: null }), loadPlannerPreferencesForUser: vi.fn() }));
vi.mock('@/lib/planner/load-week', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/lib/planner/load-week')>()), loadPlannerWeekForUser: loadWeek }));

beforeEach(() => {
  loadWeek.mockReset();
  loadWeek.mockResolvedValue({ occurrences: [] });
});

/** planner_blocks lookup returns `block`; planner_block_exceptions upsert echoes the row. */
function tables(block: Partial<PlannerBlock> | null) {
  const upsert = vi.fn((row: Record<string, unknown>) => ({ select: () => ({ single: async () => ({ data: { id: 'x', ...row }, error: null }) }) }));
  const filters: string[] = [];
  from.mockImplementation((table: string) => {
    if (table === 'planner_blocks' || table === 'habits') {
      const builder = {
        select: () => builder,
        eq: (column: string, value: string) => { filters.push(`${column}=${value}`); return builder; },
        maybeSingle: async () => ({ data: table === 'habits' ? { created_at: '2026-08-01T00:00:00Z' } : block, error: null }),
      };
      return builder;
    }
    return { upsert };
  });
  return { upsert, filters };
}

describe('setPlannerBlockException', () => {
  beforeEach(() => from.mockReset());

  it('rejects skipping a task block (task sessions are deleted, not skipped)', async () => {
    const { upsert, filters } = tables({ source_type: 'task' });
    const result = await setPlannerBlockException('b1', '2026-08-26', { skipped: true });
    expect(result.error).toMatch(/task/i);
    expect(upsert).not.toHaveBeenCalled();
    expect(filters).toEqual(expect.arrayContaining(['id=b1', 'user_id=user-1']));
  });

  it('rejects skipping a block that is not the user’s', async () => {
    const { upsert } = tables(null);
    expect((await setPlannerBlockException('b1', '2026-08-26', { skipped: true })).error).toBeTruthy();
    expect(upsert).not.toHaveBeenCalled();
  });

  it('allows skipping a habit block', async () => {
    const { upsert } = tables({ source_type: 'habit' });
    const result = await setPlannerBlockException('b1', '2026-08-26', { skipped: true });
    expect(result.error).toBeNull();
    expect(upsert).toHaveBeenCalledWith(expect.objectContaining({ block_id: 'b1', is_skipped: true }), expect.anything());
  });

  it('still moves a task block without a skip check', async () => {
    const { upsert } = tables({ source_type: 'task' });
    const result = await setPlannerBlockException('b1', '2026-08-26', { movedDate: '2026-08-27' });
    expect(result.error).toBeNull();
    expect(upsert).toHaveBeenCalledWith(expect.objectContaining({ is_skipped: false, moved_date: '2026-08-27' }), expect.anything());
  });
});

function occurrence(key: string, kind: PlannerOccurrenceKind, dateKey: string, startTime: string, durationMinutes: number): PlannerOccurrence {
  return {
    id: key, occurrenceKey: key, kind, sourceId: key, title: key, dateKey, endDateKey: endDateForDuration(dateKey, startTime, durationMinutes),
    isAllDay: false, startTime, durationMinutes, colorToken: 'sage', calendarId: null, reminderOffsets: [],
  };
}

describe('setPlannerBlockException keep-in-place pin', () => {
  beforeEach(() => from.mockReset());
  const habitBlock = { id: 'b1', source_type: 'habit' as const, start_time: '09:00:00', duration_minutes: 60 };

  it('pins a manual placement that clashes with an event, judged on fresh server data', async () => {
    const { upsert } = tables(habitBlock);
    loadWeek.mockResolvedValue({ occurrences: [occurrence('event:e1:2026-08-26', 'event', '2026-08-26', '10:30', 30)] });
    const result = await setPlannerBlockException('b1', '2026-08-26', { startTime: '10:00', durationMinutes: null });
    expect(result.error).toBeNull();
    expect(loadWeek).toHaveBeenCalledWith(expect.objectContaining({ userId: 'user-1', timeZone: 'UTC' }), '2026-08-24', '2026-08-26');
    expect(upsert).toHaveBeenCalledWith(expect.objectContaining({ start_time: '10:00', keep_in_place: true }), { onConflict: 'block_id,original_date' });
  });

  it('counts private events while the privacy lock is on, matching auto-resolve', async () => {
    const { upsert } = tables(habitBlock);
    loadWeek.mockImplementation(async (context: { includePrivate: boolean }) => ({
      occurrences: context.includePrivate ? [{ ...occurrence('event:private:2026-08-26', 'event', '2026-08-26', '10:30', 30), isPrivate: true }] : [],
    }));
    await setPlannerBlockException('b1', '2026-08-26', { startTime: '10:00' });
    expect(loadWeek).toHaveBeenCalledWith(expect.objectContaining({ includePrivate: true }), expect.anything(), expect.anything());
    expect(upsert).toHaveBeenCalledWith(expect.objectContaining({ keep_in_place: true }), expect.anything());
  });

  it('judges a re-time on an already moved day on that day and keeps the moved date', async () => {
    const { upsert } = tables(habitBlock);
    loadWeek.mockResolvedValue({ occurrences: [occurrence('event:e1:2026-08-27', 'event', '2026-08-27', '10:30', 30)] });
    await setPlannerBlockException('b1', '2026-08-26', { movedDate: '2026-08-27', startTime: '10:00', durationMinutes: 60 });
    expect(loadWeek).toHaveBeenCalledWith(expect.anything(), '2026-08-24', '2026-08-27');
    expect(upsert).toHaveBeenCalledWith(expect.objectContaining({ moved_date: '2026-08-27', start_time: '10:00', keep_in_place: true }), expect.anything());
  });

  it('judges a placement moved to another date on that date, with the block duration when not overridden', async () => {
    const { upsert } = tables(habitBlock);
    loadWeek.mockResolvedValue({ occurrences: [occurrence('external:x', 'external', '2026-08-31', '09:45', 30)] });
    await setPlannerBlockException('b1', '2026-08-26', { movedDate: '2026-08-31', startTime: '09:00' });
    expect(loadWeek).toHaveBeenCalledWith(expect.anything(), '2026-08-31', '2026-08-31');
    expect(upsert).toHaveBeenCalledWith(expect.objectContaining({ keep_in_place: true }), expect.anything());
  });

  it('leaves keep_in_place out (so an existing pin survives) when the placement does not clash', async () => {
    const { upsert } = tables(habitBlock);
    loadWeek.mockResolvedValue({ occurrences: [
      occurrence('habit:b1:2026-08-26', 'habit', '2026-08-26', '10:00', 60),
      occurrence('task:other:2026-08-26', 'task', '2026-08-26', '10:00', 60),
      occurrence('event:e1:2026-08-26', 'event', '2026-08-26', '11:00', 30),
    ] });
    await setPlannerBlockException('b1', '2026-08-26', { startTime: '10:00', durationMinutes: 60 });
    expect(upsert.mock.calls[0][0]).not.toHaveProperty('keep_in_place');
  });

  it('does not check clashes for a skip', async () => {
    const { upsert } = tables(habitBlock);
    await setPlannerBlockException('b1', '2026-08-26', { skipped: true });
    expect(loadWeek).not.toHaveBeenCalled();
    expect(upsert.mock.calls[0][0]).not.toHaveProperty('keep_in_place');
  });

  it('still saves the move, without a pin, when the clash check cannot load', async () => {
    const { upsert } = tables(habitBlock);
    loadWeek.mockRejectedValue(new Error('read failed'));
    expect((await setPlannerBlockException('b1', '2026-08-26', { startTime: '10:00' })).error).toBeNull();
    expect(upsert).toHaveBeenCalledWith(expect.objectContaining({ start_time: '10:00' }), expect.anything());
    expect(upsert.mock.calls[0][0]).not.toHaveProperty('keep_in_place');
  });
});

/** Every lookup finds an owned row; insert/upsert echo the written row. */
function ownedTables() {
  const writes: Record<string, unknown>[] = [];
  const echo = (row: Record<string, unknown>) => {
    writes.push(row);
    return { select: () => ({ single: async () => ({ data: { id: 'x', ...row }, error: null }) }) };
  };
  from.mockImplementation(() => {
    const builder = {
      select: () => builder,
      eq: () => builder,
      maybeSingle: async () => ({ data: { id: 'owned', source_type: 'habit' }, error: null }),
      insert: echo,
      upsert: echo,
    };
    return builder;
  });
  return writes;
}

const STEP_ERROR = 'Duration must use 5-minute steps.';

describe('planner duration validation (5-minute steps)', () => {
  beforeEach(() => from.mockReset());

  const blockInput = (durationMinutes: number) => ({ sourceType: 'task' as const, sourceId: 't1', startDate: '2026-08-26', startTime: '09:00', durationMinutes });
  const eventInput = (durationMinutes: number) => ({ title: 'Focus', calendarId: 'c1', isAllDay: false, startDate: '2026-08-26', startTime: '09:00', durationMinutes });

  it.each([5, 10, 1440])('accepts a %i-minute block', async (minutes) => {
    const writes = ownedTables();
    const result = await createPlannerBlock(blockInput(minutes));
    expect(result.error).toBeNull();
    expect(writes[0]).toEqual(expect.objectContaining({ duration_minutes: minutes }));
  });

  it.each([3, 7, 0, 1445])('rejects a %i-minute block', async (minutes) => {
    const writes = ownedTables();
    expect((await createPlannerBlock(blockInput(minutes))).error).toBe(STEP_ERROR);
    expect(writes).toHaveLength(0);
  });

  it.each([5, 10, 1440])('accepts a %i-minute block exception', async (minutes) => {
    const writes = ownedTables();
    const result = await setPlannerBlockException('b1', '2026-08-26', { durationMinutes: minutes });
    expect(result.error).toBeNull();
    expect(writes[0]).toEqual(expect.objectContaining({ duration_minutes: minutes }));
  });

  it.each([3, 7, 0, 1445])('rejects a %i-minute block exception', async (minutes) => {
    const writes = ownedTables();
    expect((await setPlannerBlockException('b1', '2026-08-26', { durationMinutes: minutes })).error).toBe(STEP_ERROR);
    expect(writes).toHaveLength(0);
  });

  it.each([5, 10, 1440, 2880])('accepts a %i-minute timed event', async (minutes) => {
    const writes = ownedTables();
    const result = await createPlannerEvent(eventInput(minutes));
    expect(result.error).toBeNull();
    expect(writes[0]).toEqual(expect.objectContaining({ duration_minutes: minutes }));
  });

  it.each([3, 7, 0, 2885])('rejects a %i-minute timed event', async (minutes) => {
    const writes = ownedTables();
    expect((await createPlannerEvent(eventInput(minutes))).error).toBe(STEP_ERROR);
    expect(writes).toHaveLength(0);
  });

  it('defaults a timed event without a duration to 60 minutes', async () => {
    const writes = ownedTables();
    const result = await createPlannerEvent({ title: 'Focus', calendarId: 'c1', isAllDay: false, startDate: '2026-08-26', startTime: '09:00' });
    expect(result.error).toBeNull();
    expect(writes[0]).toEqual(expect.objectContaining({ duration_minutes: 60 }));
  });

  it('stores no duration for an all-day event', async () => {
    const writes = ownedTables();
    const result = await createPlannerEvent({ title: 'Holiday', calendarId: 'c1', isAllDay: true, startDate: '2026-08-26' });
    expect(result.error).toBeNull();
    expect(writes[0]).toEqual(expect.objectContaining({ duration_minutes: null }));
  });

  it('clears the duration on a block exception when durationMinutes is null', async () => {
    const writes = ownedTables();
    const result = await setPlannerBlockException('b1', '2026-08-26', { durationMinutes: null });
    expect(result.error).toBeNull();
    expect(writes[0]).toEqual(expect.objectContaining({ duration_minutes: null }));
  });

  it('rejects a non-integer duration', async () => {
    const writes = ownedTables();
    expect((await createPlannerEvent(eventInput(7.5))).error).toBe(STEP_ERROR);
    expect(writes).toHaveLength(0);
  });
});

/** planner_blocks lookup returns `block`; exception upsert/delete calls are recorded. */
function restoreTables(block: { id: string; source_type: 'task' | 'habit' } | null, { writeError = null as { message: string } | null } = {}) {
  const calls: { table: string; op: string; row?: Record<string, unknown>; filters: string[]; options?: unknown }[] = [];
  from.mockImplementation((table: string) => {
    const filters: string[] = [];
    const result = async () => ({ data: null, error: writeError });
    const builder: Record<string, unknown> = {
      select: () => builder,
      eq: (column: string, value: string) => { filters.push(`${column}=${value}`); return builder; },
      maybeSingle: async () => ({ data: table === 'planner_blocks' ? block : null, error: null }),
      upsert: (row: Record<string, unknown>, options: unknown) => { calls.push({ table, op: 'upsert', row, filters, options }); return { then: (resolve: (value: unknown) => void) => resolve({ data: null, error: writeError }) }; },
      delete: () => { calls.push({ table, op: 'delete', filters }); return builder; },
      then: (resolve: (value: unknown) => void) => result().then(resolve),
    };
    return builder;
  });
  return calls;
}

describe('restorePlannerBlockException (Undo)', () => {
  beforeEach(() => from.mockReset());

  it('removes the exception when the occurrence had none before', async () => {
    const calls = restoreTables({ id: 'b1', source_type: 'task' });
    const result = await restorePlannerBlockException('b1', '2026-08-26', null);
    expect(result.error).toBeNull();
    const removal = calls.find((call) => call.op === 'delete');
    expect(removal?.table).toBe('planner_block_exceptions');
    expect(removal?.filters).toEqual(expect.arrayContaining(['block_id=b1', 'original_date=2026-08-26', 'user_id=user-1']));
    expect(calls.some((call) => call.op === 'upsert')).toBe(false);
  });

  it('puts back the exact previous exception values', async () => {
    const calls = restoreTables({ id: 'b1', source_type: 'habit' });
    const result = await restorePlannerBlockException('b1', '2026-08-26', { isSkipped: false, movedDate: '2026-08-27', startTime: '07:15:00', durationMinutes: 45 });
    expect(result.error).toBeNull();
    const write = calls.find((call) => call.op === 'upsert');
    expect(write?.table).toBe('planner_block_exceptions');
    expect(write?.row).toEqual({ user_id: 'user-1', block_id: 'b1', original_date: '2026-08-26', is_skipped: false, moved_date: '2026-08-27', start_time: '07:15', duration_minutes: 45 });
    expect(write?.options).toEqual({ onConflict: 'block_id,original_date' });
  });

  it('keeps null columns of the previous exception null', async () => {
    const calls = restoreTables({ id: 'b1', source_type: 'habit' });
    await restorePlannerBlockException('b1', '2026-08-26', { isSkipped: false, movedDate: null, startTime: '06:00', durationMinutes: null });
    expect(calls.find((call) => call.op === 'upsert')?.row).toEqual(expect.objectContaining({ moved_date: null, start_time: '06:00', duration_minutes: null, is_skipped: false }));
  });

  it('checks block ownership before writing anything', async () => {
    const calls = restoreTables(null);
    const result = await restorePlannerBlockException('b1', '2026-08-26', null);
    expect(result.error).toMatch(/not found/i);
    expect(calls).toHaveLength(0);
  });

  it('filters the ownership lookup by the verified user', async () => {
    const filters: string[] = [];
    from.mockImplementation(() => {
      const builder: Record<string, unknown> = {
        select: () => builder,
        eq: (column: string, value: string) => { filters.push(`${column}=${value}`); return builder; },
        maybeSingle: async () => ({ data: null, error: null }),
      };
      return builder;
    });
    await restorePlannerBlockException('b1', '2026-08-26', null);
    expect(filters).toEqual(expect.arrayContaining(['id=b1', 'user_id=user-1']));
  });

  it('rejects an empty previous state (it could never have been stored)', async () => {
    const calls = restoreTables({ id: 'b1', source_type: 'habit' });
    const result = await restorePlannerBlockException('b1', '2026-08-26', { isSkipped: false, movedDate: null, startTime: null, durationMinutes: null });
    expect(result.error).toBeTruthy();
    expect(calls).toHaveLength(0);
  });

  it('never restores a skip onto a task block', async () => {
    const calls = restoreTables({ id: 'b1', source_type: 'task' });
    const result = await restorePlannerBlockException('b1', '2026-08-26', { isSkipped: true, movedDate: null, startTime: null, durationMinutes: null });
    expect(result.error).toMatch(/task/i);
    expect(calls).toHaveLength(0);
  });

  it('validates the restored values', async () => {
    const calls = restoreTables({ id: 'b1', source_type: 'habit' });
    expect((await restorePlannerBlockException('b1', 'not-a-date', null)).error).toBeTruthy();
    expect((await restorePlannerBlockException('b1', '2026-08-26', { isSkipped: false, movedDate: null, startTime: '25:00', durationMinutes: null })).error).toBeTruthy();
    expect((await restorePlannerBlockException('b1', '2026-08-26', { isSkipped: false, movedDate: null, startTime: '09:00', durationMinutes: 7 })).error).toBe(STEP_ERROR);
    expect(calls).toHaveLength(0);
  });

  it('Undo with keepInPlace and no previous exception leaves a pin-only row', async () => {
    const calls = restoreTables({ id: 'b1', source_type: 'task' });
    const result = await restorePlannerBlockException('b1', '2026-08-26', null, { keepInPlace: true });
    expect(result.error).toBeNull();
    expect(calls.some((call) => call.op === 'delete')).toBe(false);
    expect(calls.find((call) => call.op === 'upsert')?.row).toEqual({
      user_id: 'user-1', block_id: 'b1', original_date: '2026-08-26', is_skipped: false, moved_date: null, start_time: null, duration_minutes: null, keep_in_place: true,
    });
  });

  it('Undo with keepInPlace restores the exact previous exception and pins it', async () => {
    const calls = restoreTables({ id: 'b1', source_type: 'habit' });
    const result = await restorePlannerBlockException('b1', '2026-08-26', { isSkipped: false, movedDate: '2026-08-27', startTime: '13:00:00', durationMinutes: 45, keepInPlace: false }, { keepInPlace: true });
    expect(result.error).toBeNull();
    expect(calls.find((call) => call.op === 'upsert')?.row).toEqual({
      user_id: 'user-1', block_id: 'b1', original_date: '2026-08-26', is_skipped: false, moved_date: '2026-08-27', start_time: '13:00', duration_minutes: 45, keep_in_place: true,
    });
  });

  it('restores a known previous pin exactly, including a pin-only previous state', async () => {
    const calls = restoreTables({ id: 'b1', source_type: 'habit' });
    await restorePlannerBlockException('b1', '2026-08-26', { isSkipped: false, movedDate: null, startTime: null, durationMinutes: null, keepInPlace: true });
    await restorePlannerBlockException('b1', '2026-08-26', { isSkipped: false, movedDate: null, startTime: '06:00', durationMinutes: null, keepInPlace: false });
    const rows = calls.filter((call) => call.op === 'upsert').map((call) => call.row);
    expect(rows[0]).toEqual(expect.objectContaining({ start_time: null, keep_in_place: true }));
    expect(rows[1]).toEqual(expect.objectContaining({ start_time: '06:00', keep_in_place: false }));
  });

  it('restores a pin-only previous exception as exactly that row (no delete)', async () => {
    const calls = restoreTables({ id: 'b1', source_type: 'task' });
    const result = await restorePlannerBlockException('b1', '2026-08-26', { isSkipped: false, movedDate: null, startTime: null, durationMinutes: null, keepInPlace: true });
    expect(result.error).toBeNull();
    expect(calls.map((call) => call.op)).toEqual(['upsert']);
    expect(calls[0].row).toEqual({
      user_id: 'user-1', block_id: 'b1', original_date: '2026-08-26', is_skipped: false, moved_date: null, start_time: null, duration_minutes: null, keep_in_place: true,
    });
  });

  it('restores a pinned previous exception with moves, with or without the keepInPlace option', async () => {
    const calls = restoreTables({ id: 'b1', source_type: 'habit' });
    const previous = { isSkipped: false, movedDate: '2026-08-27', startTime: '13:00:00', durationMinutes: 45, keepInPlace: true };
    expect((await restorePlannerBlockException('b1', '2026-08-26', previous)).error).toBeNull();
    expect((await restorePlannerBlockException('b1', '2026-08-26', previous, { keepInPlace: true })).error).toBeNull();
    const expected = { user_id: 'user-1', block_id: 'b1', original_date: '2026-08-26', is_skipped: false, moved_date: '2026-08-27', start_time: '13:00', duration_minutes: 45, keep_in_place: true };
    expect(calls.filter((call) => call.op === 'upsert').map((call) => call.row)).toEqual([expected, expected]);
  });

  it('rejects a pin-only previous state sent without keepInPlace (the client must pass the stored pin)', async () => {
    const calls = restoreTables({ id: 'b1', source_type: 'task' });
    const result = await restorePlannerBlockException('b1', '2026-08-26', { isSkipped: false, movedDate: null, startTime: null, durationMinutes: null });
    expect(result.error).toMatch(/Nothing to restore/);
    expect(calls).toHaveLength(0);
  });

  it('reports a failed write as an error', async () => {
    restoreTables({ id: 'b1', source_type: 'habit' }, { writeError: { message: 'boom' } });
    const result = await restorePlannerBlockException('b1', '2026-08-26', { isSkipped: false, movedDate: null, startTime: '09:00', durationMinutes: null });
    expect(result.error).toBeTruthy();
  });
});

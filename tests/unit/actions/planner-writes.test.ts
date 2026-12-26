import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { PlannerEventInput } from '@/actions/planner';

type Row = Record<string, unknown>;

/** A small database with the planner's unique, boundary and cascade rules. `fail` rejects matching writes. */
const db = vi.hoisted(() => ({
  tables: {} as Record<string, Record<string, unknown>[]>,
  fail: (() => false) as (table: string, op: string, values: unknown) => boolean,
  log: [] as string[],
}));

function table(name: string) {
  const rows = () => (db.tables[name] ??= []);
  const uniqueKey = name === 'planner_event_exceptions' ? ['event_id', 'original_date'] : name === 'planner_block_exceptions' ? ['block_id', 'original_date'] : ['id'];
  const problem = (row: Row) => {
    if (name === 'planner_events' && (row.recurrence ? row.recurrence_until && (row.recurrence_until as string) < (row.start_date as string) : row.recurrence_until !== row.start_date)) return 'planner_events_recurrence_boundary';
    if (rows().some((other) => other !== row && other.id !== row.id && uniqueKey.every((column) => other[column] === row[column]))) return 'duplicate key';
    return null;
  };
  let op = 'select';
  let values: Row | Row[] = {};
  let options: { onConflict?: string; ignoreDuplicates?: boolean } = {};
  let range: [number, number] | null = null;
  const filters: ((row: Row) => boolean)[] = [];
  const time = (value: unknown) => typeof value === 'string' && /^\d\d:\d\d$/.test(value) ? `${value}:00` : value;

  const execute = (): { data: Row[] | null; error: { message: string } | null } => {
    const matches = (row: Row) => filters.every((filter) => filter(row));
    if (op !== 'select') {
      db.log.push(`${op} ${name}`);
      if (db.fail(name, op, values)) return { data: null, error: { message: 'connection lost' } };
    }
    const before = structuredClone(rows());
    const fail = (message: string) => { db.tables[name] = before; return { data: null, error: { message } }; };
    if (op === 'insert' || op === 'upsert') {
      const saved: Row[] = [];
      for (const value of [values].flat()) {
        const conflict = op === 'upsert' ? rows().find((row) => options.onConflict!.split(',').every((column) => row[column] === value[column])) : undefined;
        if (conflict && options.ignoreDuplicates) continue;
        const row = conflict ?? { id: `new-${rows().length}`, keep_in_place: false };
        Object.assign(row, structuredClone(value));
        if (!conflict) rows().push(row);
        const message = problem(row);
        if (message) return fail(message);
        saved.push(row);
      }
      return { data: structuredClone(saved), error: null };
    }
    const found = rows().filter(matches);
    if (op === 'update') {
      for (const row of found) {
        Object.assign(row, structuredClone(values));
        const message = problem(row);
        if (message) return fail(message);
      }
    }
    if (op === 'delete') {
      db.tables[name] = rows().filter((row) => !matches(row));
      if (name === 'planner_events') db.tables.planner_event_exceptions = db.tables.planner_event_exceptions.filter((row) => !found.some((event) => event.id === row.event_id));
    }
    return { data: structuredClone(range ? found.slice(range[0], range[1] + 1) : found), error: null };
  };
  const one = async (required: boolean) => {
    const { data, error } = execute();
    return error || (required && !data?.length) ? { data: null, error: error ?? { message: 'no rows' } } : { data: data?.[0] ?? null, error: null };
  };
  const query = {
    select: () => query,
    insert: (row: Row) => { op = 'insert'; values = row; return query; },
    upsert: (row: Row | Row[], given: typeof options) => { op = 'upsert'; values = row; options = given; return query; },
    update: (row: Row) => { op = 'update'; values = row; return query; },
    delete: () => { op = 'delete'; return query; },
    // SQL `=` never matches null.
    eq: (column: string, value: unknown) => { filters.push((row) => row[column] !== null && value !== null && time(row[column]) === time(value)); return query; },
    is: (column: string, value: unknown) => { filters.push((row) => row[column] === value); return query; },
    gte: (column: string, value: string) => { filters.push((row) => (row[column] as string) >= value); return query; },
    order: () => query,
    range: (from: number, to: number) => { range = [from, to]; return query; },
    single: () => one(true),
    maybeSingle: () => one(false),
    then: (resolve: (result: unknown) => unknown, reject: (error: unknown) => unknown) => Promise.resolve().then(execute).then(resolve, reject),
  };
  return query;
}

vi.mock('server-only', () => ({}));
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => ({ auth: { getClaims: async () => ({ data: { claims: { sub: 'user' } }, error: null }) }, from: table }) }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('@/lib/privacy', () => ({ isPrivacyUnlocked: async () => false }));

import { deletePlannerEvent, restorePlannerBlockException, updatePlannerEvent } from '@/actions/planner';

const START = '2026-08-24';

function series(overrides: Row = {}): Row {
  return {
    id: 'series', user_id: 'user', calendar_id: 'calendar', title: 'Standup', is_all_day: false, start_date: START, start_time: '09:00:00',
    duration_minutes: 30, all_day_duration_days: 1, location: null, notes: null, recurrence: { interval: 1, frequency: 'DAILY' }, recurrence_until: null,
    reminder_offsets: [0, 10], ...overrides,
  };
}

function exception(originalDate: string, overrides: Row = {}): Row {
  return { id: `x-${originalDate}`, user_id: 'user', event_id: 'series', original_date: originalDate, is_cancelled: true, override_data: null, moved_date: null, ...overrides };
}

const moved = (originalDate: string, movedDate: string) => exception(originalDate, { is_cancelled: false, moved_date: movedDate, override_data: { title: 'Moved', start_date: movedDate } });

function input(startDate: string, overrides: Partial<PlannerEventInput> = {}): PlannerEventInput {
  return {
    title: 'Standup', calendarId: 'calendar', isAllDay: false, startDate, startTime: '09:00', durationMinutes: 30, location: '', notes: '',
    recurrence: { frequency: 'DAILY', interval: 1 }, reminderOffsets: [10, 0], ...overrides,
  };
}

const events = () => db.tables.planner_events;
const exceptions = () => db.tables.planner_event_exceptions;
const oldSeries = () => events().find((row) => row.id === 'series');
const newSeries = () => events().find((row) => row.id !== 'series');

beforeEach(() => {
  db.tables = { planner_calendars: [{ id: 'calendar', user_id: 'user' }, { id: 'other', user_id: 'user' }], planner_events: [series()], planner_event_exceptions: [], planner_blocks: [{ id: 'block', user_id: 'user', source_type: 'habit' }], planner_block_exceptions: [] };
  db.fail = () => false;
  db.log = [];
});

describe('editing an entire series', () => {
  it('keeps the start, and every exception, when only the title changed on a later occurrence', async () => {
    db.tables.planner_event_exceptions = [exception('2026-08-25'), exception('2026-08-28')];
    expect((await updatePlannerEvent('series', input('2026-08-26', { title: 'Sync' }), 'series', '2026-08-26')).error).toBeNull();
    expect(oldSeries()).toMatchObject({ title: 'Sync', start_date: START });
    expect(exceptions().map((row) => row.original_date)).toEqual(['2026-08-25', '2026-08-28']);
  });

  it('measures the move from the day the opened occurrence was shown on', async () => {
    db.tables.planner_event_exceptions = [moved(START, '2026-08-25')];
    await updatePlannerEvent('series', input('2026-08-25', { title: 'Sync' }), 'series', START);
    expect(oldSeries()).toMatchObject({ title: 'Sync', start_date: START });
    await updatePlannerEvent('series', input('2026-08-27'), 'series', START);
    expect(oldSeries()?.start_date).toBe('2026-08-26');
  });

  it('moves a weekly series by the same number of days and takes its exceptions along', async () => {
    db.tables.planner_events = [series({ recurrence: { interval: 1, frequency: 'WEEKLY' } })];
    db.tables.planner_event_exceptions = [exception('2026-08-31'), exception('2026-09-14')];
    const result = await updatePlannerEvent('series', input('2026-09-09', { recurrence: { frequency: 'WEEKLY', interval: 1 } }), 'series', '2026-09-07');
    expect(result.error).toBeNull();
    expect(oldSeries()?.start_date).toBe('2026-08-26');
    expect(exceptions().map((row) => row.original_date)).toEqual(['2026-09-02', '2026-09-16']);
  });

  it.each(['series', 'following'] as const)('moves an occurrence that only has its own title along with the %s', async (scope) => {
    const weekly = { recurrence: { frequency: 'WEEKLY', interval: 1 } } as const;
    db.tables.planner_events = [series(weekly)];
    db.tables.planner_event_exceptions = [exception('2026-09-14', { is_cancelled: false, override_data: { title: 'Guest', start_date: '2026-09-14' } })];
    expect((await updatePlannerEvent('series', input('2026-09-08', weekly), scope, '2026-09-07')).error).toBeNull();
    expect(exceptions()).toEqual([expect.objectContaining({ original_date: '2026-09-15', moved_date: null, override_data: { title: 'Guest', start_date: '2026-09-15' } })]);
  });

  it('keeps exceptions on their dates when a daily series starts later', async () => {
    db.tables.planner_event_exceptions = [exception('2026-08-30')];
    await updatePlannerEvent('series', input('2026-08-26'), 'series', START);
    expect(oldSeries()?.start_date).toBe('2026-08-26');
    expect(exceptions().map((row) => row.original_date)).toEqual(['2026-08-30']);
  });

  it('does not bring back days after an earlier split when only the title changed', async () => {
    db.tables.planner_events = [series({ recurrence_until: '2026-08-27' })];
    await updatePlannerEvent('series', input('2026-08-26', { title: 'Sync' }), 'series', '2026-08-26');
    expect(oldSeries()).toMatchObject({ title: 'Sync', recurrence_until: '2026-08-27' });
  });

  it('clears only the later exceptions when the pattern changed', async () => {
    db.tables.planner_event_exceptions = [exception('2026-08-25'), exception('2026-08-28')];
    await updatePlannerEvent('series', input('2026-08-26', { recurrence: { frequency: 'DAILY', interval: 2 } }), 'series', '2026-08-26');
    expect(exceptions().map((row) => row.original_date)).toEqual(['2026-08-25']);
  });

  it('starts on the submitted date when the series becomes a single event', async () => {
    expect((await updatePlannerEvent('series', input('2026-08-26', { recurrence: null }), 'series', '2026-08-26')).error).toBeNull();
    expect(oldSeries()).toMatchObject({ start_date: '2026-08-26', recurrence: null, recurrence_until: '2026-08-26' });
  });

  it('puts the exceptions back when the series itself could not be saved', async () => {
    db.tables.planner_events = [series({ recurrence: { interval: 1, frequency: 'WEEKLY' } })];
    db.tables.planner_event_exceptions = [exception('2026-08-31')];
    db.fail = (name, op) => name === 'planner_events' && op === 'update' && db.log.filter((entry) => entry === 'update planner_events').length === 1;
    const result = await updatePlannerEvent('series', input('2026-08-26', { recurrence: { frequency: 'WEEKLY', interval: 1 } }), 'series', START);
    expect(result.error).toBeTruthy();
    expect(oldSeries()?.start_date).toBe(START);
    expect(exceptions()).toEqual([exception('2026-08-31')]);
  });
});

describe('editing one occurrence', () => {
  const FIELDS = 'Repeat, all-day, calendar and reminders belong to the whole series. Choose “Entire series” to change them.';

  it.each([
    ['all-day', { isAllDay: true }], ['calendar', { calendarId: 'other' }], ['reminders', { reminderOffsets: [30] }], ['repeat', { recurrence: null }],
  ])('rejects a changed %s value', async (_name, change) => {
    expect((await updatePlannerEvent('series', input('2026-08-26', change), 'occurrence', '2026-08-26')).error).toBe(FIELDS);
    expect(exceptions()).toEqual([]);
  });

  it('saves when those values are unchanged', async () => {
    expect((await updatePlannerEvent('series', input('2026-08-26', { title: 'Sync' }), 'occurrence', '2026-08-26')).error).toBeNull();
    expect(exceptions()).toEqual([expect.objectContaining({ original_date: '2026-08-26', override_data: expect.objectContaining({ title: 'Sync' }) })]);
  });

  it('rejects an unknown scope without writing', async () => {
    expect((await updatePlannerEvent('series', input('2026-08-26'), 'everything' as never, '2026-08-26')).error).toBeTruthy();
    expect((await deletePlannerEvent('series', 'everything' as never, '2026-08-26')).error).toBeTruthy();
    expect(db.log).toEqual([]);
  });
});

describe('editing this and following', () => {
  it('starts the new series on the submitted date and ends the old one before the original date', async () => {
    expect((await updatePlannerEvent('series', input('2026-08-28'), 'following', '2026-08-26')).error).toBeNull();
    expect(newSeries()?.start_date).toBe('2026-08-28');
    expect(oldSeries()).toMatchObject({ start_date: START, recurrence_until: '2026-08-25' });
  });

  it('hands the later exceptions to the new series and shortens the old one last', async () => {
    db.tables.planner_event_exceptions = [exception('2026-08-25'), moved('2026-08-26', '2026-08-27'), exception('2026-08-28')];
    await updatePlannerEvent('series', input('2026-08-26'), 'following', '2026-08-26');
    expect(exceptions().map((row) => [row.original_date, row.event_id])).toEqual([['2026-08-25', 'series'], ['2026-08-28', newSeries()?.id]]);
    expect(db.log).toEqual(['insert planner_events', 'upsert planner_event_exceptions', 'update planner_events', 'delete planner_event_exceptions']);
  });

  it('keeps an occurrence that was moved off the repeat days on its own day, with the new values', async () => {
    const recurrence = { frequency: 'WEEKLY' as const, interval: 1, byWeekday: ['MO' as const, 'WE' as const] };
    db.tables.planner_events = [series({ recurrence })];
    db.tables.planner_event_exceptions = [moved('2026-08-26', '2026-08-27'), exception('2026-08-31')];
    expect((await updatePlannerEvent('series', input('2026-08-27', { title: 'Sync', recurrence }), 'following', '2026-08-26')).error).toBeNull();
    expect(newSeries()).toMatchObject({ title: 'Sync', start_date: '2026-08-26' });
    expect(exceptions()).toEqual([
      expect.objectContaining({ event_id: newSeries()?.id, original_date: '2026-08-26', moved_date: '2026-08-27', override_data: expect.objectContaining({ title: 'Sync', start_date: '2026-08-27' }) }),
      expect.objectContaining({ event_id: newSeries()?.id, original_date: '2026-08-31' }),
    ]);
  });

  it.each(['following', 'series'] as const)('refuses a date outside the repeat days, which would hide the occurrence (%s)', async (scope) => {
    const recurrence = { frequency: 'WEEKLY' as const, interval: 1, byWeekday: ['MO' as const, 'WE' as const] };
    db.tables.planner_events = [series({ recurrence })];
    expect((await updatePlannerEvent('series', input('2026-08-27', { recurrence }), scope, '2026-08-26')).error).toMatch(/does not repeat on that date/);
    expect(db.log).toEqual([]);
  });

  it('keeps weekly exceptions on their occurrences when the weekday changes', async () => {
    db.tables.planner_events = [series({ recurrence: { interval: 1, frequency: 'WEEKLY' } })];
    db.tables.planner_event_exceptions = [exception('2026-09-07')];
    await updatePlannerEvent('series', input('2026-09-02', { recurrence: { frequency: 'WEEKLY', interval: 1 } }), 'following', '2026-08-31');
    expect(exceptions()).toEqual([expect.objectContaining({ event_id: newSeries()?.id, original_date: '2026-09-09' })]);
  });

  it('gives the new series only the remaining count, counting cancelled days, and takes a typed count as is', async () => {
    db.tables.planner_events = [series({ recurrence: { count: 5, interval: 1, frequency: 'DAILY' } })];
    db.tables.planner_event_exceptions = [exception('2026-08-25')];
    await updatePlannerEvent('series', input('2026-08-26', { recurrence: { frequency: 'DAILY', interval: 1, count: 5 } }), 'following', '2026-08-26');
    expect(newSeries()?.recurrence).toMatchObject({ count: 3 });

    db.tables.planner_events = [series({ recurrence: { count: 5, interval: 1, frequency: 'DAILY' } })];
    await updatePlannerEvent('series', input('2026-08-26', { recurrence: { frequency: 'DAILY', interval: 1, count: 4 } }), 'following', '2026-08-26');
    expect(newSeries()?.recurrence).toMatchObject({ count: 4 });
  });

  it('keeps the end of a series that was already cut short', async () => {
    db.tables.planner_events = [series({ recurrence_until: '2026-08-30' })];
    await updatePlannerEvent('series', input('2026-08-26'), 'following', '2026-08-26');
    expect(newSeries()?.recurrence_until).toBe('2026-08-30');
  });

  it('changes the whole series from its first occurrence', async () => {
    expect((await updatePlannerEvent('series', input(START, { title: 'Sync' }), 'following', START)).error).toBeNull();
    expect(events()).toEqual([expect.objectContaining({ id: 'series', title: 'Sync', start_date: START, recurrence_until: null })]);
  });

  it.each([
    ['the insert', 'insert planner_events'], ['handing over the exceptions', 'upsert planner_event_exceptions'],
    ['shortening the old series', 'update planner_events'], ['the cleanup', 'delete planner_event_exceptions'],
  ])('leaves the original series and exceptions unchanged when %s fails', async (_step, write) => {
    db.tables.planner_event_exceptions = [exception('2026-08-26'), exception('2026-08-28')];
    let failed = false;
    db.fail = (name, op) => { const now = !failed && `${op} ${name}` === write; failed ||= now; return now; };
    expect((await updatePlannerEvent('series', input('2026-08-26'), 'following', '2026-08-26')).error).toBeTruthy();
    expect(failed).toBe(true);
    expect(events()).toEqual([series()]);
    expect(exceptions()).toEqual([exception('2026-08-26'), exception('2026-08-28')]);
  });

  it('leaves a duplicate, never a loss, when the connection stays down after the exceptions moved', async () => {
    db.tables.planner_event_exceptions = [exception('2026-08-28')];
    db.fail = (name, op) => op !== 'insert' && db.log.length > 2;
    const result = await updatePlannerEvent('series', input('2026-08-26'), 'following', '2026-08-26');
    expect(result.error).toMatch(/partly saved/);
    expect(oldSeries()).toEqual(series());
    expect(newSeries()).toBeTruthy();
    expect(exceptions()).toEqual([exception('2026-08-28', { event_id: newSeries()?.id })]);
  });
});

describe('deleting this and following', () => {
  it('ends the series the day before and keeps earlier exceptions', async () => {
    db.tables.planner_event_exceptions = [exception('2026-08-25'), exception('2026-08-28')];
    expect((await deletePlannerEvent('series', 'following', '2026-08-26')).error).toBeNull();
    expect(oldSeries()?.recurrence_until).toBe('2026-08-25');
    expect(exceptions().map((row) => row.original_date)).toEqual(['2026-08-25']);
  });

  it('deletes the whole series from its first occurrence', async () => {
    expect((await deletePlannerEvent('series', 'following', START)).error).toBeNull();
    expect(events()).toEqual([]);
  });

  it('reports a failed cleanup', async () => {
    db.fail = (name, op) => name === 'planner_event_exceptions' && op === 'delete';
    expect((await deletePlannerEvent('series', 'following', '2026-08-26')).error).toBeTruthy();
  });
});

describe('Undo of a block change with the expected state', () => {
  const DAY = '2026-08-26';
  const CHANGED = 'This block was changed since, so nothing was undone.';
  const stored = (overrides: Row = {}): Row => ({ id: 'bx', user_id: 'user', block_id: 'block', original_date: DAY, is_skipped: false, moved_date: null, start_time: '10:00:00', duration_minutes: null, keep_in_place: false, ...overrides });
  const at = (startTime: string) => ({ isSkipped: false, movedDate: null, startTime, durationMinutes: null, keepInPlace: false });
  const saved = () => db.tables.planner_block_exceptions;

  it('restores the previous values while the stored exception still matches', async () => {
    db.tables.planner_block_exceptions = [stored()];
    expect((await restorePlannerBlockException('block', DAY, at('08:00:00'), { expected: at('10:00') })).error).toBeNull();
    expect(saved()).toEqual([stored({ start_time: '08:00' })]);
  });

  it('removes the exception, or leaves only a pin, while it still matches', async () => {
    db.tables.planner_block_exceptions = [stored()];
    expect((await restorePlannerBlockException('block', DAY, null, { keepInPlace: true, expected: at('10:00') })).error).toBeNull();
    expect(saved()).toEqual([stored({ start_time: null, keep_in_place: true })]);
    const pinned = { ...at('10:00'), startTime: null, keepInPlace: true };
    expect((await restorePlannerBlockException('block', DAY, null, { expected: pinned })).error).toBeNull();
    expect(saved()).toEqual([]);
  });

  it.each([
    ['time', { start_time: '14:00:00' }], ['day', { moved_date: '2026-08-27' }], ['length', { duration_minutes: 45 }],
    ['skip', { is_skipped: true }], ['pin', { keep_in_place: true }],
  ])('keeps a newer change of the %s', async (_name, change) => {
    db.tables.planner_block_exceptions = [stored(change)];
    for (const previous of [null, at('08:00')]) {
      expect((await restorePlannerBlockException('block', DAY, previous, { expected: at('10:00') })).error).toBe(CHANGED);
    }
    expect(saved()).toEqual([stored(change)]);
  });

  it('does not bring back an exception that was removed since', async () => {
    expect((await restorePlannerBlockException('block', DAY, at('08:00'), { expected: at('10:00') })).error).toBe(CHANGED);
    expect(saved()).toEqual([]);
  });

  it('writes over nothing when no exception was expected', async () => {
    expect((await restorePlannerBlockException('block', DAY, at('08:00'), { expected: null })).error).toBeNull();
    expect(saved()).toEqual([expect.objectContaining({ start_time: '08:00' })]);
    expect((await restorePlannerBlockException('block', DAY, at('07:00'), { expected: null })).error).toBe(CHANGED);
    expect((await restorePlannerBlockException('block', DAY, null, { expected: null })).error).toBe(CHANGED);
    expect(saved()).toEqual([expect.objectContaining({ start_time: '08:00' })]);
  });

  it('rejects an invalid expected state', async () => {
    db.tables.planner_block_exceptions = [stored()];
    expect((await restorePlannerBlockException('block', DAY, null, { expected: at('25:00') })).error).toBe('Enter a valid time.');
    expect(saved()).toHaveLength(1);
  });
});

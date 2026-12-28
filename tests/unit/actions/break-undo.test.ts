import { beforeEach, expect, it, vi } from 'vitest';
import { markBreakDay, unmarkBreakDay, restoreBreakDay } from '@/actions/breaks';
import type { BreakRecord } from '@/lib/breaks';

const a = '00000000-0000-4000-8000-000000000001';
const b = '00000000-0000-4000-8000-000000000002';
const c = '00000000-0000-4000-8000-000000000003';
let rows: (BreakRecord & { user_id: string })[] = [];
let fail: string | null = null;
let writes = 0;
let lostReplyAt = 0;
let faults: ('ok' | 'failed' | 'lost')[] = [];
function builder() {
  let op = 'select';
  let payload: Record<string, unknown> = {};
  const filters: ((row: typeof rows[number]) => boolean)[] = [];
  const run = () => {
    const found = rows.filter((row) => filters.every((f) => f(row)));
    if (op !== 'select') writes++;
    const fault = op === 'select' ? 'ok' : faults[writes - 1] ?? 'ok';
    if (fault === 'failed') return { data: null, error: { message: 'write failed' } };
    if (op === fail) { fail = null; return { data: null, error: { message: 'write failed' } }; }
    if (op === 'insert') {
      if (rows.some((row) => row.id === payload.id)) return { data: null, error: { message: 'duplicate id' } };
      const row = { id: c, ...payload } as typeof rows[number];
      rows.push(row);
      return writes === lostReplyAt || fault === 'lost' ? { data: null, error: { message: 'reply lost' } } : { data: [row], error: null };
    }
    if (op === 'delete') rows = rows.filter((row) => !found.includes(row));
    if (op === 'update') found.forEach((row) => Object.assign(row, payload));
    return op !== 'select' && (writes === lostReplyAt || fault === 'lost') ? { data: null, error: { message: 'reply lost' } } : { data: found, error: null };
  };
  const query: any = {
    select: () => query, order: () => query,
    eq: (key: keyof typeof rows[number], value: unknown) => { filters.push((r) => r[key] === value); return query; },
    is: (key: keyof typeof rows[number], value: unknown) => query.eq(key, value),
    neq: (key: keyof typeof rows[number], value: unknown) => { filters.push((r) => r[key] !== value); return query; },
    lte: (key: 'start_date', value: string) => { filters.push((r) => r[key] <= value); return query; },
    gte: (key: 'end_date', value: string) => { filters.push((r) => r[key] >= value); return query; },
    insert: (value: Record<string, unknown>) => { op = 'insert'; payload = value; return query; },
    update: (value: Record<string, unknown>) => { op = 'update'; payload = value; return query; },
    delete: () => { op = 'delete'; return query; },
    single: async () => { const result = run(); return { ...result, data: result.data?.[0] ?? null }; },
    maybeSingle: async () => query.single(),
    then: (resolve: (value: unknown) => void) => resolve(run()),
  };
  return query;
}
vi.mock('@/lib/auth/server-client', () => ({ getClaimsClient: async () => ({ userId: 'owner', supabase: { from: builder } }) }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
const row = (id: string, start: string, end: string, label: string | null = 'Trip') => ({ id, start_date: `2026-11-${start}`, end_date: `2026-11-${end}`, label, user_id: 'owner' });
beforeEach(() => { rows = []; writes = 0; fail = null; lostReplyAt = 0; faults = []; });

it.each([
  ['merge labelled neighbours', [row(a, '10', '14', 'Beach'), row(b, '16', '20', 'Family')], markBreakDay],
  ['split labelled range', [row(a, '10', '20')], unmarkBreakDay],
  ['remove single day', [row(a, '15', '15')], unmarkBreakDay],
  ['isolated day', [], markBreakDay],
  ['left neighbour', [row(a, '10', '14', 'Beach')], markBreakDay],
  ['right neighbour', [row(b, '16', '20', null)], markBreakDay],
  ['unlabelled left and labelled right', [row(a, '10', '14', null), row(b, '16', '20', 'Family')], markBreakDay],
  ['first day', [row(a, '15', '20', 'Beach')], unmarkBreakDay],
  ['last day', [row(a, '10', '15', null)], unmarkBreakDay],
  ['single day between two breaks', [row(a, '10', '14'), row(b, '15', '15', 'Rest'), row(c, '16', '20', null)], unmarkBreakDay],
] as const)('round trips %s with original ids and labels', async (_, initial, action) => {
  rows = structuredClone([...initial]);
  const before = structuredClone(rows);
  const result = await action('2026-11-15');
  expect(result.error).toBeNull();
  expect((await restoreBreakDay(result.data!.snapshot)).error).toBeNull();
  expect(rows.sort((x, y) => x.id.localeCompare(y.id))).toEqual(before);
});

it('refuses a changed neighbourhood without writes', async () => {
  const result = await markBreakDay('2026-11-15');
  rows[0].label = 'Changed';
  writes = 0;
  expect((await restoreBreakDay(result.data!.snapshot)).error?.message).toMatch(/changed since/);
  expect(writes).toBe(0);
});

it('rejects foreign rows without writing', async () => {
  const result = await markBreakDay('2026-11-15');
  rows[0].user_id = 'other';
  writes = 0;
  expect((await restoreBreakDay(result.data!.snapshot)).error).not.toBeNull();
  expect(writes).toBe(0);
});

it.each([{}, null, { day: '2026-02-31', before: [], after: [] },
  { day: '2026-11-15', before: Array(5).fill(row(a, '15', '15')), after: [] },
  { day: '2026-11-15', before: [row(a, '15', '15')], after: [] },
  { day: '2026-11-15', before: [{ ...row(a, '15', '15'), label: 'x'.repeat(81) }], after: [] },
])('rejects invalid snapshot %j', async (snapshot) => {
  expect((await restoreBreakDay(snapshot)).error).not.toBeNull();
  expect(writes).toBe(0);
});

it('compensates if trimming a restored merge fails', async () => {
  rows = [row(a, '10', '14'), row(b, '16', '20')];
  const result = await markBreakDay('2026-11-15');
  const after = structuredClone(rows);
  fail = 'update';
  expect((await restoreBreakDay(result.data!.snapshot)).error?.message).toBe('write failed');
  expect(rows).toEqual(after);
});

it('refuses a row moved outside the neighbourhood', async () => {
  rows = [row(a, '15', '15')];
  const result = await unmarkBreakDay('2026-11-15');
  rows.push(row(a, '25', '26'));
  writes = 0;
  expect((await restoreBreakDay(result.data!.snapshot)).error?.message).toMatch(/changed since/);
  expect(writes).toBe(0);
});

it('cannot overwrite a foreign id when restoring a deleted row', async () => {
  rows = [row(a, '15', '15')];
  const result = await unmarkBreakDay('2026-11-15');
  rows.push({ ...row(a, '25', '26'), user_id: 'other' });
  const foreign = structuredClone(rows);
  expect((await restoreBreakDay(result.data!.snapshot)).error).not.toBeNull();
  expect(rows).toEqual(foreign);
});

it('rejects forged labels, ranges, overlap and excessive rows', async () => {
  const clean = (value: ReturnType<typeof row>) => {
    return { id: value.id, start_date: value.start_date, end_date: value.end_date, label: value.label };
  };
  const badRows = [
    [{ ...clean(row(a, '15', '15')), label: 'x'.repeat(81) }],
    [clean(row(a, '25', '26'))],
    [clean(row(a, '10', '20')), clean(row(b, '14', '16'))],
    Array(5).fill(clean(row(a, '15', '15'))),
  ];
  for (const before of badRows) {
    expect((await restoreBreakDay({ day: '2026-11-15', before, after: [] })).error).not.toBeNull();
  }
  expect(writes).toBe(0);
});

it.each([
  ['marking a break day', [row(a, '10', '20')], markBreakDay],
  ['unmarking a normal day', [row(a, '10', '14')], unmarkBreakDay],
] as const)('%s and its undo write nothing', async (_, initial, action) => {
  rows = structuredClone([...initial]);
  const result = await action('2026-11-15');
  expect(result.data!.changed).toBe(false);
  expect((await restoreBreakDay(result.data!.snapshot)).error).toBeNull();
  expect(writes).toBe(0);
  expect(rows).toEqual(initial);
});

it.each([
  ['insert', [row(a, '10', '14'), row(b, '16', '20')], markBreakDay],
  ['delete', [], markBreakDay],
  ['insert', [row(a, '15', '15')], unmarkBreakDay],
  ['update', [row(a, '10', '20')], unmarkBreakDay],
  ['delete', [row(a, '10', '20')], unmarkBreakDay],
] as const)('leaves the breaks as they were when the undo %s fails: %j', async (operation, initial, action) => {
  rows = structuredClone([...initial]);
  const result = await action('2026-11-15');
  const after = structuredClone(rows);
  fail = operation;
  const restored = await restoreBreakDay(result.data!.snapshot);
  if (operation === 'delete' && initial.length) {
    expect(restored.error?.message).toMatch(/partly restore/);
    expect(rows.some((r) => r.start_date === '2026-11-10' && r.end_date === '2026-11-20')).toBe(true);
  } else {
    expect(restored.error?.message).toBe('write failed');
    expect(rows).toEqual(after);
  }
});

it.each([
  ['mark insert', [row(a, '10', '14'), row(b, '16', '20')], markBreakDay, 1],
  ['mark trim', [row(a, '10', '14'), row(b, '16', '20')], markBreakDay, 2],
  ['unmark expand', [row(a, '10', '20')], unmarkBreakDay, 1],
  ['unmark delete', [row(a, '10', '20')], unmarkBreakDay, 2],
] as const)('preserves covered days after lost %s reply', async (_, initial, action, writeIndex) => {
  rows = structuredClone([...initial]);
  const result = await action('2026-11-15');
  const covered = structuredClone(rows);
  writes = 0;
  lostReplyAt = writeIndex;
  const restored = await restoreBreakDay(result.data!.snapshot);
  for (const original of covered) {
    for (let day = Number(original.start_date.slice(-2)); day <= Number(original.end_date.slice(-2)); day++) {
      if (day === 15) continue;
      const key = `2026-11-${day}`;
      expect(rows.some((r) => r.start_date <= key && r.end_date >= key)).toBe(true);
    }
  }
  if (restored.error) expect(restored.error.message).toMatch(/partly restore/);
});

it.each([
  ['merge', [row(a, '10', '14', 'Beach'), row(b, '16', '20', null)], markBreakDay],
  ['split', [row(a, '10', '20')], unmarkBreakDay],
  ['trim', [row(a, '15', '20')], unmarkBreakDay],
  ['removal', [row(a, '15', '15')], unmarkBreakDay],
] as const)('no mix of failed writes and lost replies loses a covered day when undoing a %s', async (_, initial, action) => {
  const kinds = ['ok', 'failed', 'lost'] as const;
  const covers = (list: typeof rows, day: number) => list.some((r) => r.start_date <= `2026-11-${day}` && r.end_date >= `2026-11-${day}`);
  for (let code = 0; code < 3 ** 5; code++) {
    rows = structuredClone([...initial]);
    faults = [];
    const snapshot = (await action('2026-11-15')).data!.snapshot;
    const covered = structuredClone(rows);
    writes = 0;
    faults = Array.from({ length: 5 }, (__, index) => kinds[Math.floor(code / 3 ** index) % 3]);
    const { error } = await restoreBreakDay(snapshot);
    for (let day = 10; day <= 20; day++) if (day !== 15 && covers(covered, day)) expect(covers(rows, day), `${faults} day ${day}`).toBe(true);
    const sorted = [...rows].sort((x, y) => x.id.localeCompare(y.id));
    if (!error) expect(sorted, `${faults}`).toEqual(initial);
    else if (!/partly restore/.test(error.message)) expect(sorted, `${faults}`).toEqual([...covered].sort((x, y) => x.id.localeCompare(y.id)));
  }
});

it('round trips an overlapping neighbourhood with more than four rows', async () => {
  rows = Array.from({ length: 6 }, (_, i) => row(`00000000-0000-4000-8000-${String(i + 10).padStart(12, '0')}`, '10', '20', `Label ${i}`));
  const before = structuredClone(rows);
  const result = await unmarkBreakDay('2026-11-15');
  expect(result.error).toBeNull();
  expect((await restoreBreakDay(result.data!.snapshot)).error).toBeNull();
  expect(rows.sort((a, b) => a.id.localeCompare(b.id))).toEqual(before);
});

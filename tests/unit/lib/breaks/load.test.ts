import { describe, expect, it } from 'vitest';
import { BREAK_LOOKBACK_DAYS, breakLookbackStart, loadUserBreaks } from '@/lib/breaks/server';

type Row = { id: string; user_id: string; start_date: string; end_date: string; label: string | null };

/** Chainable stand-in for the Supabase query builder: records filters and serves pages of `rows`. */
function fakeClient(rows: Row[], failAt?: number) {
  const calls: { filters: string[]; range: [number, number] }[] = [];
  const client = {
    from(table: string) {
      const filters: string[] = [`from:${table}`];
      const builder = {
        select(columns: string) { filters.push(`select:${columns}`); return builder; },
        eq(column: string, value: string) { filters.push(`eq:${column}=${value}`); return builder; },
        gte(column: string, value: string) { filters.push(`gte:${column}=${value}`); return builder; },
        lte(column: string, value: string) { filters.push(`lte:${column}=${value}`); return builder; },
        order(column: string) { filters.push(`order:${column}`); return builder; },
        range(from: number, to: number) {
          calls.push({ filters, range: [from, to] });
          if (failAt === calls.length) return Promise.resolve({ data: null, error: { message: 'boom' } });
          return Promise.resolve({ data: rows.slice(from, to + 1), error: null });
        },
      };
      return builder;
    },
  };
  return { client, calls };
}

const row = (id: string, start_date: string, end_date: string, label: string | null = null): Row => ({ id, user_id: 'user', start_date, end_date, label });

describe('loadUserBreaks', () => {
  it('reads only the owner’s breaks overlapping the range and expands them to day keys inside it', async () => {
    const { client, calls } = fakeClient([row('b1', '2026-08-01', '2026-08-03', 'Trip'), row('b2', '2026-08-30', '2026-09-02')]);
    const result = await loadUserBreaks(client as never, 'user', '2026-08-02', '2026-08-31');
    expect(calls[0].filters).toEqual(expect.arrayContaining([
      'from:user_breaks', 'eq:user_id=user', 'lte:start_date=2026-08-31', 'gte:end_date=2026-08-02',
    ]));
    expect(result.breaks.map((item) => item.id)).toEqual(['b1', 'b2']);
    expect([...result.days].sort()).toEqual(['2026-08-02', '2026-08-03', '2026-08-30', '2026-08-31']);
  });

  it('pages past the 1000-row limit', async () => {
    const many = Array.from({ length: 1001 }, (_, index) => row(`b${index}`, '2026-08-10', '2026-08-10'));
    const { client, calls } = fakeClient(many);
    const result = await loadUserBreaks(client as never, 'user', '2026-08-01', '2026-08-31');
    expect(calls.map((call) => call.range)).toEqual([[0, 999], [1000, 1999]]);
    expect(result.breaks).toHaveLength(1001);
  });

  it('treats a failed read as no breaks (days behave as before the feature)', async () => {
    const { client } = fakeClient([row('b1', '2026-08-01', '2026-08-03')], 1);
    const result = await loadUserBreaks(client as never, 'user', '2026-08-01', '2026-08-31');
    expect(result.breaks).toEqual([]);
    expect(result.days.size).toBe(0);
    expect(result.error).toBe('boom');
  });
});

describe('breakLookbackStart', () => {
  it('reaches back far enough for a year of streak and lateness history', () => {
    expect(BREAK_LOOKBACK_DAYS).toBeGreaterThanOrEqual(373);
    expect(breakLookbackStart('2026-08-31')).toBe('2025-07-27');
  });
});

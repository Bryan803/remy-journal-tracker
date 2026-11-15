import { describe, expect, it } from 'vitest';
import { loadDayTaskStatesThrough, loadLatenessBlockExceptions } from '@/lib/planner/lateness-reads';

/** Minimal chainable stand-in for the Supabase query builder: records filters and serves pages of `rows`. */
function fakeClient(rows: { id: string }[], failAt?: number) {
  const calls: { filters: string[]; range: [number, number] }[] = [];
  const client = {
    from(table: string) {
      const filters: string[] = [`from:${table}`];
      const builder = {
        select(columns: string) { filters.push(`select:${columns}`); return builder; },
        eq(column: string, value: string) { filters.push(`eq:${column}=${value}`); return builder; },
        lte(column: string, value: string) { filters.push(`lte:${column}=${value}`); return builder; },
        or(value: string) { filters.push(`or:${value}`); return builder; },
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

const rows = (count: number) => Array.from({ length: count }, (_, index) => ({ id: `r${index}` }));

describe('loadLatenessBlockExceptions', () => {
  it('reads lookback Monday → today for the user, ordered by unique keys, paged past 1000 rows', async () => {
    const { client, calls } = fakeClient(rows(1200));
    const result = await loadLatenessBlockExceptions(client as never, 'user', '2026-08-26');
    expect(result.error).toBeNull();
    expect(result.data).toHaveLength(1200);
    expect(calls.map((call) => call.range)).toEqual([[0, 999], [1000, 1999]]);
    // 60 days before 2026-08-26 is Sat 2026-06-27; its Monday is 2026-06-22.
    expect(calls[0].filters).toEqual([
      'from:planner_block_exceptions', 'select:*', 'eq:user_id=user',
      'or:and(original_date.gte.2026-06-22,original_date.lte.2026-08-26),and(moved_date.gte.2026-06-22,moved_date.lte.2026-08-26)',
      'order:original_date', 'order:id',
    ]);
  });

  it('returns the error when any page fails', async () => {
    const { client } = fakeClient(rows(1200), 2);
    expect(await loadLatenessBlockExceptions(client as never, 'user', '2026-08-26')).toEqual({ data: null, error: { message: 'boom' } });
  });
});

describe('loadDayTaskStatesThrough', () => {
  it('reads every state through the date, ordered by unique keys, paged past 1000 rows', async () => {
    const { client, calls } = fakeClient(rows(2000));
    const result = await loadDayTaskStatesThrough(client as never, 'user', '2026-08-26');
    expect(result.data).toHaveLength(2000);
    // Exactly 2000 rows: a third (empty) page proves the end.
    expect(calls.map((call) => call.range)).toEqual([[0, 999], [1000, 1999], [2000, 2999]]);
    expect(calls[0].filters).toEqual([
      'from:day_task_states', 'select:*', 'eq:user_id=user', 'lte:state_date=2026-08-26', 'order:state_date', 'order:id',
    ]);
  });

  it('returns the error when any page fails', async () => {
    const { client } = fakeClient(rows(1500), 1);
    expect((await loadDayTaskStatesThrough(client as never, 'user', '2026-08-26')).error).toEqual({ message: 'boom' });
  });
});

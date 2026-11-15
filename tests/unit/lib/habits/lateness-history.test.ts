import { describe, expect, it } from 'vitest';
import { loadHabitLatenessHistory } from '@/lib/habits/lateness-history';

/** Minimal chainable stand-in for the Supabase query builder: records filters and serves pages of `rows`. */
function fakeClient(rows: { id: string; habit_id: string; completed_date: string }[], failAt?: number) {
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

const rows = (count: number) => Array.from({ length: count }, (_, index) => ({ id: `c${index}`, habit_id: 'h', completed_date: '2026-08-01' }));

describe('loadHabitLatenessHistory', () => {
  it('reads the bounded window for the user and pages past the 1000-row limit', async () => {
    const { client, calls } = fakeClient(rows(1500));
    const result = await loadHabitLatenessHistory(client as never, 'user', '2026-08-26');
    expect(result).toHaveLength(1500);
    expect(calls.map((call) => call.range)).toEqual([[0, 999], [1000, 1999]]);
    expect(calls[0].filters).toEqual(expect.arrayContaining([
      'from:habit_completions', 'eq:habits.user_id=user', 'gte:completed_date=2026-06-22', 'lte:completed_date=2026-08-26',
    ]));
  });

  it('returns undefined when any page fails, so no badges are guessed', async () => {
    const { client } = fakeClient(rows(1500), 2);
    expect(await loadHabitLatenessHistory(client as never, 'user', '2026-08-26')).toBeUndefined();
  });
});

import { describe, expect, it } from 'vitest';
import { loadHabitEntryLog, loadStatisticsCompletions } from '@/lib/stats/completion-reads';

/** Chainable stand-in for the Supabase query builder: serves pages of `count` rows, records filters and page ranges. */
function fakeClient(count: number, failAt?: number) {
  const calls: { filters: string[]; range: [number, number] }[] = [];
  const client = {
    from(table: string) {
      const filters: string[] = [`from:${table}`];
      const record = (name: string) => (...args: unknown[]) => { filters.push(`${name}:${args.map((arg) => JSON.stringify(arg)).join(',')}`); return builder; };
      const builder = {
        select: record('select'), eq: record('eq'), gte: record('gte'), lte: record('lte'), order: record('order'),
        range(from: number, to: number) {
          calls.push({ filters, range: [from, to] });
          if (failAt === calls.length) return Promise.resolve({ data: null, error: { message: 'boom' } });
          const rows = Array.from({ length: count }, (_, index) => ({ id: `c${index}` }));
          return Promise.resolve({ data: rows.slice(from, to + 1), error: null });
        },
      };
      return builder;
    },
  };
  return { client, calls };
}

describe('loadStatisticsCompletions', () => {
  it('assembles every completion past the 1000-row API limit, requesting pages until a short page', async () => {
    const { client, calls } = fakeClient(2300);
    const result = await loadStatisticsCompletions(client as never, { userId: 'user', endDateKey: '2026-08-31', startDateKey: '2026-07-01', includePrivate: true });
    expect(result.data).toHaveLength(2300);
    expect(result.data?.at(-1)).toEqual({ id: 'c2299' });
    expect(calls.map((call) => call.range)).toEqual([[0, 999], [1000, 1999], [2000, 2999]]);
  });

  it('reads previous-period start through range end, keeping the owner and privacy filters, with unique order keys', async () => {
    const { client, calls } = fakeClient(0);
    await loadStatisticsCompletions(client as never, { userId: 'user', endDateKey: '2026-08-31', startDateKey: '2026-07-01', includePrivate: false });
    expect(calls[0].filters).toEqual([
      'from:habit_completions', 'select:"*, habits!inner (user_id, is_private)"', 'eq:"habits.user_id","user"',
      // From the previous period's start, so the comparison has its rows; the model narrows to the range itself.
      'gte:"completed_date","2026-07-01"', 'lte:"completed_date","2026-08-31"',
      'eq:"habits.is_private",false', 'order:"completed_date"', 'order:"id"',
    ]);
  });

  it('applies no private filter when privacy is unlocked', async () => {
    const { client, calls } = fakeClient(0);
    await loadStatisticsCompletions(client as never, { userId: 'user', endDateKey: '2026-08-31', startDateKey: '2026-07-01', includePrivate: true });
    expect(calls[0].filters.some((filter) => filter.includes('is_private",'))).toBe(false);
  });

  it('returns an error instead of partial rows when a page fails', async () => {
    const { client } = fakeClient(1500, 2);
    expect(await loadStatisticsCompletions(client as never, { userId: 'user', endDateKey: '2026-08-31', startDateKey: '2026-07-01', includePrivate: true }))
      .toEqual({ data: null, error: { message: 'boom' } });
  });
});

describe('loadHabitEntryLog', () => {
  it('assembles every entry of the habit past the 1000-row API limit, newest first with unique order keys', async () => {
    const { client, calls } = fakeClient(1000);
    const result = await loadHabitEntryLog(client as never, 'habit');
    expect(result.data).toHaveLength(1000);
    expect(calls.map((call) => call.range)).toEqual([[0, 999], [1000, 1999]]);
    expect(calls[0].filters).toEqual([
      'from:habit_completions', 'select:"*"', 'eq:"habit_id","habit"',
      'order:"completed_date",{"ascending":false}', 'order:"id",{"ascending":false}',
    ]);
  });
});

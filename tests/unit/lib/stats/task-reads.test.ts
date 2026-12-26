import { describe, expect, it } from 'vitest';
import { loadStatisticsListTasks, loadStatisticsTaskRows } from '@/lib/stats/task-reads';

/** Chainable stand-in for the Supabase query builder: per-table row counts, records filters and page ranges. */
function fakeClient(counts: Record<string, number>, failTable?: string) {
  const calls: { table: string; filters: string[]; range: [number, number] }[] = [];
  const client = {
    from(table: string) {
      const filters: string[] = [];
      const builder = {
        select(columns: string) { filters.push(`select:${columns}`); return builder; },
        eq(column: string, value: string) { filters.push(`eq:${column}=${value}`); return builder; },
        lte(column: string, value: string) { filters.push(`lte:${column}=${value}`); return builder; },
        gte(column: string, value: string) { filters.push(`gte:${column}=${value}`); return builder; },
        order(column: string) { filters.push(`order:${column}`); return builder; },
        range(from: number, to: number) {
          calls.push({ table, filters, range: [from, to] });
          if (table === failTable) return Promise.resolve({ data: null, error: { message: 'boom' } });
          const rows = Array.from({ length: counts[table] ?? 0 }, (_, index) => ({ id: `${table}-${index}` }));
          return Promise.resolve({ data: rows.slice(from, to + 1), error: null });
        },
      };
      return builder;
    },
  };
  return { client, calls };
}

const rangesFor = (calls: ReturnType<typeof fakeClient>['calls'], table: string) => calls.filter((call) => call.table === table).map((call) => call.range);

describe('loadStatisticsTaskRows', () => {
  it('assembles every row past the 1000-row API limit for all three task tables', async () => {
    const { client, calls } = fakeClient({ day_tasks: 2500, day_task_states: 1000, day_task_assignment_events: 1001 });
    const result = await loadStatisticsTaskRows(client as never, 'user', '2026-08-30');
    expect(result.dayTasks.data).toHaveLength(2500);
    expect(result.taskStates.data).toHaveLength(1000);
    expect(result.assignmentEvents.data).toHaveLength(1001);
    // Pages are requested until a short page.
    expect(rangesFor(calls, 'day_tasks')).toEqual([[0, 999], [1000, 1999], [2000, 2999]]);
    expect(rangesFor(calls, 'day_task_states')).toEqual([[0, 999], [1000, 1999]]);
    expect(rangesFor(calls, 'day_task_assignment_events')).toEqual([[0, 999], [1000, 1999]]);
    // The newest states (last in order) are kept.
    expect(result.taskStates.data?.at(-1)).toEqual({ id: 'day_task_states-999' });
  });

  it('keeps the user filter and existing bounds, with unique order keys', async () => {
    const { client, calls } = fakeClient({});
    await loadStatisticsTaskRows(client as never, 'user', '2026-08-30');
    const filtersFor = (table: string) => calls.find((call) => call.table === table)?.filters;
    expect(filtersFor('day_tasks')).toEqual(['select:*', 'eq:user_id=user', 'order:task_date', 'order:created_at', 'order:id']);
    expect(filtersFor('day_task_states')).toEqual(['select:*', 'eq:user_id=user', 'lte:state_date=2026-08-30', 'order:state_date', 'order:id']);
    expect(filtersFor('day_task_assignment_events')).toEqual(['select:*', 'eq:user_id=user', 'order:effective_at', 'order:id']);
  });

  it('returns an error instead of partial rows when a page fails', async () => {
    const { client } = fakeClient({ day_tasks: 1500 }, 'day_task_states');
    const result = await loadStatisticsTaskRows(client as never, 'user', '2026-08-30');
    expect(result.taskStates).toEqual({ data: null, error: { message: 'boom' } });
    expect(result.dayTasks.data).toHaveLength(1500);
  });
});

describe('loadStatisticsListTasks', () => {
  it('reads every completed list task in the bounds past the 1000-row API limit', async () => {
    const { client, calls } = fakeClient({ tasks: 1001 });
    const result = await loadStatisticsListTasks(client as never, 'user', '2026-08-01T00:00:00.000Z', '2026-08-30T00:00:00.000Z');
    expect(result.data).toHaveLength(1001);
    expect(rangesFor(calls, 'tasks')).toEqual([[0, 999], [1000, 1999]]);
    expect(calls[0].filters).toEqual([
      'select:id, completed_at', 'eq:user_id=user', 'gte:completed_at=2026-08-01T00:00:00.000Z', 'lte:completed_at=2026-08-30T00:00:00.000Z',
      'order:completed_at', 'order:id',
    ]);
  });

  it('returns an error instead of a partial count', async () => {
    const { client } = fakeClient({ tasks: 1001 }, 'tasks');
    expect(await loadStatisticsListTasks(client as never, 'user', 'a', 'b')).toEqual({ data: null, error: { message: 'boom' } });
  });
});

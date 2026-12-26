import { describe, expect, it } from 'vitest';
import { loadPlannerEventsForWeek, withMissingParents } from '@/lib/planner/event-reads';
import { buildPlannerOccurrences } from '@/lib/planner/occurrences';
import type { PlannerCalendar, PlannerEvent } from '@/types/planner';

/** Chainable stand-in for the Supabase query builder: records filters and serves pages of `rows`. */
function fakeClient(rows: { id: string }[]) {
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
          return Promise.resolve({ data: rows.slice(from, to + 1), error: null });
        },
      };
      return builder;
    },
  };
  return { client, calls };
}

describe('loadPlannerEventsForWeek', () => {
  it('reads events whose last occurrence starts up to 366 days before Monday, for the user, paged', async () => {
    const { client, calls } = fakeClient(Array.from({ length: 1001 }, (_, index) => ({ id: `e${index}` })));
    const result = await loadPlannerEventsForWeek(client as never, 'user', '2026-08-24', '2026-08-30');
    expect(result.data).toHaveLength(1001);
    expect(calls.map((call) => call.range)).toEqual([[0, 999], [1000, 1999]]);
    expect(calls[0].filters).toEqual([
      'from:planner_events', 'select:*', 'eq:user_id=user', 'lte:start_date=2026-08-30',
      'or:recurrence_until.is.null,recurrence_until.gte.2025-08-23', 'order:start_date', 'order:id',
    ]);
  });
});

const calendar: PlannerCalendar = { id: 'calendar', user_id: 'user', name: 'Personal', color_token: 'sage', position: 0, is_default: true, is_visible: true, is_private: false, created_at: '', updated_at: '' };
const oneOff = (overrides: Partial<PlannerEvent>): PlannerEvent => ({
  id: 'event', user_id: 'user', calendar_id: 'calendar', title: 'Trip', is_all_day: true, start_date: '2026-08-23', start_time: null,
  duration_minutes: null, all_day_duration_days: 1, location: null, notes: null, recurrence: null, recurrence_until: '2026-08-23',
  reminder_offsets: [], created_at: '', updated_at: '', ...overrides,
});
// The read's window, as PostgREST applies it: start_date <= week end and (open-ended or last start >= Monday - 366).
const passesRead = (event: PlannerEvent) => event.start_date <= '2026-08-30' && (event.recurrence_until === null || event.recurrence_until >= '2025-08-23');
const weekOccurrences = (event: PlannerEvent) => buildPlannerOccurrences({
  calendars: [calendar], events: [event].filter(passesRead), eventExceptions: [], blocks: [], blockExceptions: [], tasks: [], habits: [], notes: [],
  rangeStart: '2026-08-24', rangeEnd: '2026-08-30', timeZone: 'UTC',
});

describe('planner week events that start before Monday', () => {
  it('shows an all-day event spanning Sunday to Tuesday', () => {
    const items = weekOccurrences(oneOff({ all_day_duration_days: 3 }));
    expect(items.map((item) => [item.dateKey, item.endDateKey])).toEqual([['2026-08-23', '2026-08-25']]);
  });

  it('shows a long all-day event that started months before the week', () => {
    const items = weekOccurrences(oneOff({ start_date: '2026-03-01', recurrence_until: '2026-03-01', all_day_duration_days: 200 }));
    expect(items).toHaveLength(1);
    expect(items[0].endDateKey >= '2026-08-24').toBe(true);
  });

  it('keeps a timed event from Sunday 23:00 to Monday 01:00 as a Sunday-start occurrence ending Monday', () => {
    const items = weekOccurrences(oneOff({ is_all_day: false, start_time: '23:00', duration_minutes: 120 }));
    expect(items.map((item) => [item.dateKey, item.endDateKey, item.startTime, item.durationMinutes])).toEqual([['2026-08-23', '2026-08-24', '23:00', 120]]);
  });

  it('hides events that end before Monday', () => {
    expect(weekOccurrences(oneOff({ all_day_duration_days: 1 }))).toEqual([]);
    expect(weekOccurrences(oneOff({ is_all_day: false, start_time: '20:00', duration_minutes: 60 }))).toEqual([]);
    expect(weekOccurrences(oneOff({ start_date: '2026-08-20', recurrence_until: '2026-08-20', all_day_duration_days: 4 }))).toEqual([]);
  });
});

describe('withMissingParents', () => {
  const row = (id: string) => ({ id }) as PlannerEvent;
  /** Records each id list and answers with those rows, or with an error. */
  function parentClient(error: { message: string } | null = null) {
    const requests: { table: string; owner: string; ids: string[] }[] = [];
    const client = { from: (table: string) => ({ select: () => ({ eq: (_column: string, owner: string) => ({ in: async (_id: string, ids: string[]) => {
      requests.push({ table, owner, ids });
      return error ? { data: null, error } : { data: ids.map(row), error: null };
    } }) }) }) };
    return { client: client as never, requests };
  }

  it('adds each missing parent once, for the owner, in short id lists', async () => {
    const { client, requests } = parentClient();
    const ids = Array.from({ length: 150 }, (_, index) => `p${index}`);
    const result = await withMissingParents(client, 'planner_events', 'user', [row('loaded')], ['loaded', ...ids, 'p0']);
    expect(result.data?.map((item) => item.id)).toEqual(['loaded', ...ids]);
    expect(requests.map((request) => [request.table, request.owner, request.ids.length])).toEqual([['planner_events', 'user', 100], ['planner_events', 'user', 50]]);
  });

  it('reads nothing when every parent is loaded and passes an error on', async () => {
    const idle = parentClient();
    expect((await withMissingParents(idle.client, 'planner_events', 'user', [row('loaded')], ['loaded'])).data).toEqual([row('loaded')]);
    expect(idle.requests).toEqual([]);
    const failing = parentClient({ message: 'offline' });
    expect(await withMissingParents(failing.client, 'planner_events', 'user', [], ['p1'])).toEqual({ data: null, error: { message: 'offline' } });
  });
});

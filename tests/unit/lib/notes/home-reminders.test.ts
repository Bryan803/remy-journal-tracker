import { describe, expect, it } from 'vitest';
import { HOME_REMINDER_LIMIT, loadHomeReminders } from '@/lib/notes/home';
import type { Note } from '@/types/database';

type Row = Pick<Note, 'id' | 'user_id' | 'type' | 'is_completed' | 'is_private' | 'reminder_at' | 'title'>;
interface Call { ops: string[] }

/** In-memory `notes` table that honours the filters, ordering (Postgres ASC: nulls last) and limit the loader uses. */
function fakeSupabase(rows: Row[]) {
  const calls: Call[] = [];
  const from = (table: string) => {
    expect(table).toBe('notes');
    const call: Call = { ops: [] };
    calls.push(call);
    const filters: [keyof Row, unknown][] = [];
    const orders: (keyof Row)[] = [];
    let limit: number | null = null;
    const builder = {
      select: (columns: string) => { call.ops.push(`select:${columns}`); return builder; },
      eq: (column: keyof Row, value: unknown) => { call.ops.push(`eq:${column},${value}`); filters.push([column, value]); return builder; },
      order: (column: keyof Row) => { call.ops.push(`order:${column}`); orders.push(column); return builder; },
      limit: (count: number) => { call.ops.push(`limit:${count}`); limit = count; return builder; },
      then: (resolve: (value: { data: Row[]; error: null }) => unknown) => {
        const compare = (a: Row, b: Row) => {
          for (const column of orders) {
            const left = a[column]; const right = b[column];
            if (left === right) continue;
            if (left === null) return 1;
            if (right === null) return -1;
            return String(left) < String(right) ? -1 : 1;
          }
          return 0;
        };
        const matched = rows.filter((row) => filters.every(([column, value]) => row[column] === value)).sort(compare);
        return Promise.resolve({ data: limit === null ? matched : matched.slice(0, limit), error: null }).then(resolve);
      },
    };
    return builder;
  };
  return { client: { from } as unknown as Parameters<typeof loadHomeReminders>[0], calls };
}

const reminder = (id: string, reminderAt: string | null, over: Partial<Row> = {}): Row => ({
  id, user_id: 'user-1', type: 'reminder', is_completed: false, is_private: false, reminder_at: reminderAt, title: id, ...over,
});

const ROWS: Row[] = [
  reminder('late-2', '2026-11-20T09:00:00.000Z'),
  reminder('next-week', '2026-12-07T09:00:00.000Z'),
  reminder('late-1', '2026-11-02T09:00:00.000Z'),
  reminder('no-time', null),
  reminder('tomorrow', '2026-12-01T09:00:00.000Z'),
  reminder('today', '2026-11-30T09:00:00.000Z'),
  reminder('far', '2027-03-01T09:00:00.000Z'),
  reminder('very-late', '2026-01-15T09:00:00.000Z'),
  reminder('tie-b', '2026-12-03T09:00:00.000Z'),
  reminder('tie-a', '2026-12-03T09:00:00.000Z'),
  reminder('done', '2026-11-01T09:00:00.000Z', { is_completed: true }),
  reminder('private', '2026-11-01T09:00:00.000Z', { is_private: true }),
  reminder('someone-else', '2026-11-01T09:00:00.000Z', { user_id: 'user-2' }),
  reminder('regular-note', '2026-11-01T09:00:00.000Z', { type: 'regular' }),
];

/** What the Home Reminders card renders from the reminders it is given (HomeDashboard: `reminders.slice(0, limit)`). */
const shown = (reminders: readonly Row[]) => reminders.slice(0, HOME_REMINDER_LIMIT).map((item) => item.id);

describe('Home reminders read', () => {
  it('renders the same card as the full open, public reminder list sorted by time', async () => {
    const { client } = fakeSupabase(ROWS);
    const { data } = await loadHomeReminders(client, 'user-1');
    // Full list as Home read it before the bound: every open public reminder of the user, by reminder_at (nulls last).
    const full = ROWS.filter((row) => row.user_id === 'user-1' && row.type === 'reminder' && !row.is_completed && !row.is_private)
      .sort((a, b) => (a.reminder_at ?? '￿').localeCompare(b.reminder_at ?? '￿') || a.id.localeCompare(b.id));
    expect(shown(data ?? [])).toEqual(shown(full));
    expect(shown(data ?? [])).toEqual(['very-late', 'late-1', 'late-2', 'today', 'tomorrow']);
    // The card is shown whenever there is at least one reminder.
    expect((data ?? []).length > 0).toBe(full.length > 0);
  });

  it('keeps the owner, type, open and privacy filters and reads no more rows than the card shows', async () => {
    const { client, calls } = fakeSupabase(ROWS);
    const { data } = await loadHomeReminders(client, 'user-1');
    expect(calls).toHaveLength(1);
    expect(calls[0].ops).toEqual(expect.arrayContaining(['eq:user_id,user-1', 'eq:type,reminder', 'eq:is_completed,false', 'eq:is_private,false']));
    expect((data ?? []).length).toBeLessThanOrEqual(HOME_REMINDER_LIMIT);
  });

  it('returns an empty list when the user has no open reminders', async () => {
    const { client } = fakeSupabase(ROWS.filter((row) => row.is_completed));
    const { data } = await loadHomeReminders(client, 'user-1');
    expect(data).toEqual([]);
  });
});

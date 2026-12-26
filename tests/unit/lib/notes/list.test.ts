import { describe, expect, it, vi } from 'vitest';
import { loadPublicNotes } from '@/lib/notes/list';

function fakeClient(total: number, failFrom?: number) {
  const rows = Array.from({ length: total }, (_, index) => ({ id: `n${index}` }));
  const filters: Array<[string, unknown]> = [];
  const orders: string[] = [];
  const query = {
    select: () => query,
    eq: (column: string, value: unknown) => { filters.push([column, value]); return query; },
    order: (column: string) => { orders.push(column); return query; },
    range: async (from: number, to: number) => (from === failFrom
      ? { data: null, error: { message: 'down' } }
      : { data: rows.slice(from, to + 1), error: null }),
  };
  const from = vi.fn(() => query);
  return { client: { from } as unknown as Parameters<typeof loadPublicNotes>[0], filters, orders };
}

describe('loadPublicNotes', () => {
  it('reads past the response cap, keeping the owner and privacy filters and a unique order', async () => {
    const { client, filters, orders } = fakeClient(1001);
    const { data, error } = await loadPublicNotes(client, 'user-1');
    expect(error).toBeNull();
    expect(data).toHaveLength(1001);
    expect(filters).toEqual(expect.arrayContaining([['user_id', 'user-1'], ['is_private', false]]));
    expect(orders.slice(0, 3)).toEqual(['is_pinned', 'updated_at', 'id']);
  });

  it('returns the error instead of part of the list when a later page fails', async () => {
    const { client } = fakeClient(1001, 1000);
    const { data, error } = await loadPublicNotes(client, 'user-1');
    expect(data).toBeNull();
    expect(error?.message).toBe('down');
  });
});

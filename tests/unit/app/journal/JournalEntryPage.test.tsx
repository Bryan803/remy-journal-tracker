import { beforeEach, describe, expect, it, vi } from 'vitest';
import JournalEntryPage from '@/app/journal/[date]/page';

const navigation = vi.hoisted(() => ({
  redirect: vi.fn((path: string) => {
    throw new Error(`redirect:${path}`);
  }),
  notFound: vi.fn(() => {
    throw new Error('not-found');
  }),
}));

const database = vi.hoisted(() => ({
  maybeSingle: vi.fn(),
}));

vi.mock('next/navigation', () => navigation);

vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    auth: {
      getUser: async () => ({
        data: { user: { id: 'user-1' } },
        error: null,
      }),
    },
    from: () => ({
      select() {
        return this;
      },
      eq() {
        return this;
      },
      maybeSingle: database.maybeSingle,
    }),
  }),
}));

describe('JournalEntryPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('redirects dates without an entry to editing mode', async () => {
    database.maybeSingle.mockResolvedValue({ data: null, error: null });

    await expect(
      JournalEntryPage({
        params: Promise.resolve({ date: '2026-07-30' }),
      })
    ).rejects.toThrow('redirect:/journal/2026-07-30/edit');
    expect(navigation.redirect).toHaveBeenCalledWith(
      '/journal/2026-07-30/edit'
    );
  });

  it('rejects malformed journal dates', async () => {
    await expect(
      JournalEntryPage({
        params: Promise.resolve({ date: 'not-a-date' }),
      })
    ).rejects.toThrow('not-found');
    expect(navigation.notFound).toHaveBeenCalled();
  });
});
